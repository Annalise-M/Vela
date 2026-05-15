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

  // Clean up empty corrections array
  if (merged.labelCorrections.length === 0) {
    delete merged.labelCorrections;
  }

  return merged;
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

module.exports = { mergeExtracted };
