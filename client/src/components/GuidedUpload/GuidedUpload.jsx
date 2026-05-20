import { useState, useCallback } from 'react';
import { useDropzone } from 'react-dropzone';
import { compressImage } from '../../utils/compressImage';
import styles from './GuidedUpload.module.css';

const UPLOAD_CATEGORIES = [
  {
    id: 'shop-stats',
    title: 'Shop Overview',
    label: 'Shop Stats',
    description: 'Your main dashboard showing views, visits, orders, revenue, and conversion rate.',
    where: 'Etsy → Shop Manager → Stats',
    timeRange: '30 days for daily briefs, full year for your first brief',
    priority: 'required',
  },
  {
    id: 'ads',
    title: 'Ads Performance',
    label: '30-day Ads',
    description: 'Ad spend, impressions, clicks, CTR, and return on ad spend (ROAS).',
    where: 'Etsy → Marketing → Etsy Ads',
    timeRange: '7 days for daily check-ins, 30 days for weekly reviews',
    priority: 'required',
  },
  {
    id: 'search',
    title: 'Search Analytics',
    label: 'Search Terms',
    description: 'What search terms bring visitors to your shop — impressions, clicks, and position.',
    where: 'Etsy → Stats → Search Terms',
    timeRange: '30 days',
    priority: 'recommended',
  },
  {
    id: 'traffic',
    title: 'Traffic Sources',
    label: 'Traffic Sources',
    description: 'Where your visitors come from — Etsy search, direct, social, ads, or external.',
    where: 'Etsy → Stats → Traffic Sources',
    timeRange: '30 days',
    priority: 'recommended',
  },
  {
    id: 'listings',
    title: 'Listing Performance',
    label: 'Listing Stats',
    description: 'Individual listing views, favorites, and sales to identify top performers and underperformers.',
    where: 'Etsy → Listings → Stats (per listing or overview)',
    timeRange: '30 days',
    priority: 'optional',
  },
];

const CONTEXTS = {
  first: {
    label: 'First Brief',
    description: 'Give Vela the full picture. Upload your Shop Overview + Ads + one more for a solid baseline.',
    highlighted: ['shop-stats', 'ads', 'search'],
  },
  daily: {
    label: 'Daily Check-in',
    description: 'Quick update — just your Shop Stats and Ads performance from the last 7 days.',
    highlighted: ['shop-stats', 'ads'],
  },
  weekly: {
    label: 'Weekly Review',
    description: 'Broader view — upload 30-day screenshots across all categories for trend analysis.',
    highlighted: ['shop-stats', 'ads', 'search', 'traffic', 'listings'],
  },
};

const MAX_FILES = 50;

function GuidedUpload({ files, setFiles, onGenerate, generating, connected, isFirstBrief }) {
  const [mode, setMode] = useState(isFirstBrief ? 'guided' : 'quick');
  const [context, setContext] = useState(isFirstBrief ? 'first' : 'daily');
  const [expandedCategory, setExpandedCategory] = useState(null);

  const currentContext = CONTEXTS[context];
  const MAX_PER_CATEGORY = 20;

  async function compressAndAdd(accepted, categoryId = null) {
    const category = categoryId ? UPLOAD_CATEGORIES.find(c => c.id === categoryId) : null;
    const remaining = MAX_FILES - files.length;
    const toAdd = accepted.slice(0, Math.max(0, remaining));

    const newFiles = [];
    for (const file of toAdd) {
      try {
        const { compressed, originalSize, compressedSize, savings } = await compressImage(file);
        newFiles.push({
          file: compressed,
          preview: URL.createObjectURL(compressed),
          label: category?.label || 'Screenshot',
          categoryId: categoryId || 'quick',
          originalSize,
          compressedSize,
          savings,
        });
      } catch {
        newFiles.push({
          file,
          preview: URL.createObjectURL(file),
          label: category?.label || 'Screenshot',
          categoryId: categoryId || 'quick',
          originalSize: file.size,
          compressedSize: file.size,
          savings: 0,
        });
      }
    }
    setFiles(prev => [...prev, ...newFiles]);
  }

  function removeFile(index) {
    setFiles(prev => {
      URL.revokeObjectURL(prev[index].preview);
      return prev.filter((_, i) => i !== index);
    });
  }

  const categoryFiles = (categoryId) => files.filter(f => f.categoryId === categoryId);
  const totalFiles = files.length;
  const filledCategories = UPLOAD_CATEGORIES.filter(c => categoryFiles(c.id).length > 0).length;

  return (
    <div className={styles.guided}>
      {/* Mode toggle */}
      <div className={styles.modeBar}>
        <button
          className={`${styles.modeTab} ${mode === 'quick' ? styles.modeTabActive : ''}`}
          onClick={() => setMode('quick')}
        >
          Quick Upload
        </button>
        <button
          className={`${styles.modeTab} ${mode === 'guided' ? styles.modeTabActive : ''}`}
          onClick={() => setMode('guided')}
        >
          Organize by Category
        </button>
      </div>

      {mode === 'quick' ? (
        <QuickUploadMode
          files={files}
          onDrop={(accepted) => compressAndAdd(accepted)}
          onRemove={removeFile}
          generating={generating}
        />
      ) : (
        <GuidedMode
          files={files}
          context={context}
          setContext={setContext}
          currentContext={currentContext}
          expandedCategory={expandedCategory}
          setExpandedCategory={setExpandedCategory}
          categoryFiles={categoryFiles}
          addFiles={(categoryId, accepted) => compressAndAdd(accepted, categoryId)}
          removeFile={removeFile}
          generating={generating}
          maxPerCategory={MAX_PER_CATEGORY}
          isFirstBrief={isFirstBrief}
        />
      )}

      {/* Progress + Generate */}
      <div className={styles.footer}>
        {totalFiles > 0 && mode === 'guided' && (
          <div className={styles.progress}>
            <span className={styles.progressText}>
              {filledCategories} of {currentContext.highlighted.length} suggested categories filled · {totalFiles} screenshot{totalFiles !== 1 ? 's' : ''} total
            </span>
            <div className={styles.progressBar}>
              <div
                className={styles.progressFill}
                style={{ width: `${Math.min(100, (filledCategories / currentContext.highlighted.length) * 100)}%` }}
              />
            </div>
          </div>
        )}

        <button
          className={styles.generateBtn}
          onClick={onGenerate}
          disabled={generating || (totalFiles === 0 && !connected)}
        >
          {generating
            ? 'Generating...'
            : totalFiles > 0
              ? `Generate Brief (${totalFiles} screenshot${totalFiles > 1 ? 's' : ''})`
              : connected
                ? 'Generate Brief (API data only)'
                : 'Upload screenshots to generate'}
        </button>
      </div>
    </div>
  );
}

function QuickUploadMode({ files, onDrop, onRemove, generating }) {
  const handleDrop = useCallback((accepted) => {
    onDrop(accepted);
  }, [onDrop]);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop: handleDrop,
    accept: { 'image/*': ['.png', '.jpg', '.jpeg', '.webp'] },
    maxFiles: MAX_FILES,
    maxSize: 10 * 1024 * 1024,
    disabled: generating,
  });

  return (
    <div className={styles.quickMode}>
      <div
        {...getRootProps()}
        className={`${styles.quickDropzone} ${isDragActive ? styles.quickDropzoneActive : ''} ${generating ? styles.dropzoneDisabled : ''} ${files.length > 0 ? styles.quickDropzoneCompact : ''}`}
      >
        <input {...getInputProps()} aria-label="Upload all screenshots" />
        {files.length === 0 ? (
          <div className={styles.quickDropContent}>
            <span className={styles.quickDropIcon}>+</span>
            <span className={styles.quickDropTitle}>
              {isDragActive ? 'Drop screenshots here' : 'Drop all your Etsy screenshots here'}
            </span>
            <span className={styles.quickDropHint}>
              Stats, ads, search terms, listings — Vela will sort them out
            </span>
          </div>
        ) : (
          <span className={styles.quickDropAddMore}>
            {isDragActive ? 'Drop to add' : '+ Add more screenshots'}
          </span>
        )}
      </div>

      {files.length > 0 && (
        <div className={styles.quickPreviews}>
          {files.map((f, i) => (
            <div key={i} className={styles.quickPreview}>
              <img src={f.preview} alt={f.file.name} className={styles.quickThumb} />
              <button
                className={styles.quickRemoveBtn}
                onClick={(e) => { e.stopPropagation(); onRemove(i); }}
                aria-label={`Remove ${f.file.name}`}
              >
                &times;
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function GuidedMode({
  files, context, setContext, currentContext,
  expandedCategory, setExpandedCategory, categoryFiles,
  addFiles, removeFile, generating, maxPerCategory, isFirstBrief,
}) {
  return (
    <>
      {/* Context selector */}
      <div className={styles.contextBar}>
        <span className={styles.contextLabel}>I'm doing a:</span>
        <div className={styles.contextTabs}>
          {Object.entries(CONTEXTS).map(([key, ctx]) => (
            <button
              key={key}
              className={`${styles.contextTab} ${context === key ? styles.contextTabActive : ''}`}
              onClick={() => setContext(key)}
            >
              {ctx.label}
            </button>
          ))}
        </div>
      </div>

      <p className={styles.contextDescription}>{currentContext.description}</p>

      {/* Category upload sections */}
      <div className={styles.categories}>
        {UPLOAD_CATEGORIES.map(category => {
          const isHighlighted = currentContext.highlighted.includes(category.id);
          const catFiles = categoryFiles(category.id);
          const isExpanded = expandedCategory === category.id;
          const hasFiles = catFiles.length > 0;

          return (
            <div
              key={category.id}
              className={`${styles.category} ${isHighlighted ? styles.categoryHighlighted : styles.categoryDimmed} ${hasFiles ? styles.categoryFilled : ''}`}
            >
              <button
                className={styles.categoryHeader}
                onClick={() => setExpandedCategory(isExpanded ? null : category.id)}
                aria-expanded={isExpanded}
              >
                <div className={styles.categoryLeft}>
                  <span className={styles.categoryStatus}>
                    {hasFiles ? (
                      <span className={styles.checkmark}>&#10003;</span>
                    ) : (
                      <span className={`${styles.dot} ${styles[`dot_${category.priority}`]}`} />
                    )}
                  </span>
                  <div>
                    <span className={styles.categoryTitle}>{category.title}</span>
                    <span className={`${styles.priorityLabel} ${styles[`priority_${category.priority}`]}`}>
                      {category.priority}
                    </span>
                  </div>
                </div>
                <div className={styles.categoryRight}>
                  {hasFiles && (
                    <span className={styles.fileCount}>{catFiles.length} file{catFiles.length > 1 ? 's' : ''}</span>
                  )}
                  <span className={`${styles.chevron} ${isExpanded ? styles.chevronOpen : ''}`}>&#9662;</span>
                </div>
              </button>

              {isExpanded && (
                <div className={styles.categoryBody}>
                  <p className={styles.categoryDesc}>{category.description}</p>
                  <div className={styles.categoryMeta}>
                    <span className={styles.metaItem}>
                      <strong>Where:</strong> {category.where}
                    </span>
                    <span className={styles.metaItem}>
                      <strong>Time range:</strong> {category.timeRange}
                    </span>
                  </div>

                  {catFiles.length < maxPerCategory ? (
                    <CategoryDropzone
                      categoryId={category.id}
                      onDrop={(accepted) => addFiles(category.id, accepted)}
                      disabled={generating}
                    />
                  ) : (
                    <p className={styles.categoryFull}>
                      Category full (max {maxPerCategory} screenshots)
                    </p>
                  )}

                  {catFiles.length > 0 && (
                    <div className={styles.filePreviews}>
                      {catFiles.map((f, i) => {
                        const globalIndex = files.indexOf(f);
                        return (
                          <div key={i} className={styles.filePreview}>
                            <img src={f.preview} alt={f.file.name} className={styles.thumb} />
                            <div className={styles.fileInfo}>
                              <span className={styles.fileName}>
                                {f.file.name.length > 25 ? f.file.name.slice(0, 22) + '...' : f.file.name}
                              </span>
                              {f.savings > 0 && (
                                <span className={styles.fileSavings}>
                                  {(f.originalSize / 1024).toFixed(0)}KB → {(f.compressedSize / 1024).toFixed(0)}KB
                                </span>
                              )}
                            </div>
                            <button
                              className={styles.removeBtn}
                              onClick={() => removeFile(globalIndex)}
                              aria-label={`Remove ${f.file.name}`}
                            >
                              &times;
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

function CategoryDropzone({ categoryId, onDrop, disabled }) {
  const handleDrop = useCallback((accepted) => {
    onDrop(accepted);
  }, [onDrop]);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop: handleDrop,
    accept: { 'image/*': ['.png', '.jpg', '.jpeg', '.webp'] },
    maxFiles: 20,
    maxSize: 10 * 1024 * 1024,
    disabled,
  });

  return (
    <div
      {...getRootProps()}
      className={`${styles.dropzone} ${isDragActive ? styles.dropzoneActive : ''} ${disabled ? styles.dropzoneDisabled : ''}`}
    >
      <input {...getInputProps()} aria-label={`Upload screenshots for ${categoryId}`} />
      <span className={styles.dropText}>
        {isDragActive ? 'Drop here' : 'Drop screenshot or click to upload'}
      </span>
    </div>
  );
}

export default GuidedUpload;
