// Merge multiple per-file extraction results into one unified object
// Each extraction is { label, data } where data is Claude Vision JSON

function mergeExtracted(extractions) {
  const merged = {
    labelCorrections: [],
  };

  for (const { label, data } of extractions) {
    // Collect label corrections from any extraction
    if (data.labelCorrections) {
      merged.labelCorrections.push(...data.labelCorrections);
    }

    // Merge all data fields — arrays concatenate, objects deep-merge, scalars overwrite
    for (const [key, value] of Object.entries(data)) {
      if (key === 'labelCorrections') continue;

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

module.exports = { mergeExtracted, deduplicateListings };
