// Merge multiple per-file extraction results into one unified object
// Each extraction is { label, data } where data is Claude Vision JSON

function mergeExtracted(extractions) {
  const merged = {
    labelCorrections: [],
  };

  for (const { label, data } of extractions) {
    // Collect listing prices from ALL image types — these are valid metadata
    if (data.listingPrices?.length > 0) {
      merged.listingPrices = [...(merged.listingPrices || []), ...data.listingPrices];
    }

    // For mockup/design images, collect framing notes but skip performance data
    if (data.imageType === 'TYPE_3' || data.imageType === 'TYPE_4') {
      if (data.rawNotes) {
        merged.mockupNotes = [...(merged.mockupNotes || []), data.rawNotes];
      }
      continue;
    }

    // Collect label corrections from any extraction
    if (data.labelCorrections) {
      merged.labelCorrections.push(...data.labelCorrections);
    }

    // Merge all data fields — arrays concatenate, objects deep-merge, scalars overwrite
    // Revenue and adsPerformance only accepted from TYPE_1
    for (const [key, value] of Object.entries(data)) {
      if (key === 'labelCorrections' || key === 'listingPrices') continue;

      // Only TYPE_1 can contribute revenue and ad spend data
      if ((key === 'revenue' || key === 'adsPerformance') && data.imageType !== 'TYPE_1') continue;

      if (Array.isArray(value)) {
        merged[key] = [...(merged[key] || []), ...value];
      } else if (value && typeof value === 'object') {
        merged[key] = deepMerge(merged[key] || {}, value);
      } else if (value !== null && value !== undefined) {
        merged[key] = value;
      }
    }
  }

  // Deduplicate listing arrays after merging across screenshots
  if (merged.listingPerformance) {
    merged.listingPerformance = deduplicateListings(merged.listingPerformance);
  }
  if (merged.adsPerformance?.listings) {
    merged.adsPerformance.listings = deduplicateListings(merged.adsPerformance.listings);
  }
  // Deduplicate listing prices by name
  if (merged.listingPrices) {
    merged.listingPrices = deduplicateListings(merged.listingPrices);
  }

  // Clean up empty corrections array
  if (merged.labelCorrections.length === 0) {
    delete merged.labelCorrections;
  }

  return merged;
}

// Deduplicate listings by name/title (case-insensitive), keeping the last occurrence
function deduplicateListings(listings) {
  const seen = new Map();
  for (const listing of listings) {
    const key = (listing.name || listing.title || '').toLowerCase().trim();
    if (!key) continue;
    seen.set(key, listing);
  }
  return Array.from(seen.values());
}

function deepMerge(base, addition) {
  const result = { ...base };
  for (const [key, value] of Object.entries(addition)) {
    if (Array.isArray(value)) {
      result[key] = [...(result[key] || []), ...value];
    } else if (value && typeof value === 'object') {
      result[key] = deepMerge(result[key] || {}, value);
    } else if (value !== null && value !== undefined) {
      result[key] = value;
    }
  }
  return result;
}

function detectChanges(current, previous) {
  if (!current || !previous) return [];

  const changes = [];
  const today = new Date().toISOString().split('T')[0];

  // Only compare ad toggle state when the CURRENT extraction includes ads data.
  // If the user uploaded listing manager screenshots (TYPE_2) instead of an ads
  // dashboard (TYPE_1), the absence of adsPerformance is NOT evidence of toggles OFF.
  const currentHasAdsData = current?.adsPerformance?.listings?.length > 0
    || current?.adStatus?.length > 0;

  if (currentHasAdsData) {
    const getAdListingNames = (data) => {
      const listings = data?.adsPerformance?.listings || [];
      return new Set(listings.map(l => (l.name || l.title || '').trim()).filter(Boolean));
    };

    const prevAds = getAdListingNames(previous);
    const currAds = getAdListingNames(current);

    // Detect ad toggles OFF
    for (const listing of prevAds) {
      if (!currAds.has(listing)) {
        changes.push({
          type: 'ad_toggle',
          listing,
          description: 'Toggled OFF in Etsy Ads',
          direction: 'off',
          date: today,
        });
      }
    }

    // Detect ad toggles ON
    for (const listing of currAds) {
      if (!prevAds.has(listing)) {
        changes.push({
          type: 'ad_toggle',
          listing,
          description: 'Toggled ON in Etsy Ads',
          direction: 'on',
          date: today,
        });
      }
    }
  }

  // Build CTR maps from listingPerformance or adsPerformance.listings
  const getCTRMap = (data) => {
    const map = {};
    const sources = [
      ...(data?.listingPerformance || []),
      ...(data?.adsPerformance?.listings || []),
    ];
    for (const l of sources) {
      const name = (l.name || l.title || '').trim();
      const ctr = parseFloat(l.ctr || l.CTR || 0);
      if (name && !isNaN(ctr) && ctr > 0) map[name] = ctr;
    }
    return map;
  };

  const prevCTR = getCTRMap(previous);
  const currCTR = getCTRMap(current);

  // Detect significant CTR changes (>50% shift)
  for (const [listing, currVal] of Object.entries(currCTR)) {
    const prevVal = prevCTR[listing];
    if (!prevVal || prevVal === 0) continue;
    const change = ((currVal - prevVal) / prevVal) * 100;
    if (Math.abs(change) > 50) {
      changes.push({
        type: 'ctr_shift',
        listing,
        description: `CTR shifted ${change > 0 ? '+' : ''}${change.toFixed(0)}% (${prevVal}% \u2192 ${currVal}%)`,
        date: today,
      });
    }
  }

  // Detect new favorites
  const prevFavs = previous?.shopData?.numFavorers ?? previous?.warmLeads;
  const currFavs = current?.shopData?.numFavorers ?? current?.warmLeads;
  if (prevFavs != null && currFavs != null && currFavs > prevFavs) {
    changes.push({
      type: 'other',
      listing: 'Shop',
      description: `New favorite(s) added. ${prevFavs} \u2192 ${currFavs} warm leads`,
      date: today,
    });
  }

  return changes;
}

module.exports = { mergeExtracted, deduplicateListings, detectChanges };
