import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import BriefCard from '../components/BriefCard/BriefCard';
import GuidedUpload from '../components/GuidedUpload/GuidedUpload';
import AskVela from '../components/AskVela/AskVela';
import { API, apiFetch } from '../api';
import styles from './Dashboard.module.css';

const STEP_LABELS = {
  compress: 'Compressing images...',
  extract: 'Reading screenshots...',
  merge: 'Merging data sources...',
  brief: 'Writing your brief...',
  done: 'Complete',
  error: 'Something went wrong',
};

function Dashboard() {
  const [connected, setConnected] = useState(null);
  const [settings, setSettings] = useState(null);
  const [files, setFiles] = useState([]);
  const [brief, setBriefState] = useState(() => {
    try {
      const cached = localStorage.getItem('vela-latest-brief');
      if (!cached) return null;
      const parsed = JSON.parse(cached);
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);
      return new Date(parsed.date) >= todayStart ? parsed : null;
    } catch { return null; }
  });
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(null);
  const [uploadExpanded, setUploadExpanded] = useState(false);
  const [labelCorrections, setLabelCorrections] = useState([]);
  const [briefCount, setBriefCount] = useState(0);
  const [manualChanges, setManualChanges] = useState('');
  const briefRef = useRef(null);

  function setBrief(b) {
    setBriefState(b);
    if (b) {
      localStorage.setItem('vela-latest-brief', JSON.stringify(b));
    } else {
      localStorage.removeItem('vela-latest-brief');
    }
  }

  useEffect(() => {
    Promise.all([
      apiFetch(`${API}/auth/etsy/status`).then(r => r.json()),
      apiFetch(`${API}/settings`).then(r => r.json()),
    ]).then(([auth, sett]) => {
      setConnected(auth.connected);
      setSettings(sett);
      if (!brief) {
        apiFetch(`${API}/brief/history`).then(r => r.json()).then(briefs => {
          setBriefCount(briefs.length);
          const todayStart = new Date();
          todayStart.setHours(0, 0, 0, 0);
          const todayBrief = briefs.find(b => new Date(b.date) >= todayStart);
          if (todayBrief) {
            if (sett?.stage) todayBrief.stage = sett.stage;
            setBrief(todayBrief);
          }
        });
      } else {
        apiFetch(`${API}/brief/history`).then(r => r.json()).then(briefs => {
          setBriefCount(briefs.length);
        });
      }
    }).catch(() => setConnected(false));
  }, []);

  async function handleGenerate() {
    setGenerating(true);
    setError(null);
    setProgress({ step: 'compress', detail: 'Compressing images...' });

    try {
      const formData = new FormData();

      if (files.length > 0) {
        // Files are already compressed by GuidedUpload
        for (const f of files) {
          formData.append('screenshots', f.file);
        }
        formData.append('labels', JSON.stringify(files.map(f => f.label)));
      }

      if (manualChanges.trim()) {
        formData.append('manualChanges', manualChanges.trim());
      }

      setProgress({ step: 'extract', detail: `Uploading ${files.length} screenshots...`, current: 0, total: files.length });

      const res = await apiFetch(`${API}/brief/generate`, {
        method: 'POST',
        body: files.length > 0 ? formData : JSON.stringify({}),
        headers: files.length > 0 ? undefined : { 'Content-Type': 'application/json' },
      });

      let data;
      try {
        data = await res.json();
      } catch {
        throw new Error('Server returned an invalid response. It may have timed out — try with fewer screenshots.');
      }
      if (!res.ok) throw new Error(data.error || data.details || 'Failed to generate brief');

      if (settings?.stage) data.stage = settings.stage;
      setLabelCorrections(data.labelCorrections || []);
      setProgress({ step: 'done', detail: 'Brief ready!' });
      // Clear old action checkbox state before setting new brief
      if (brief) {
        localStorage.removeItem(`vela-actions-${brief.id || brief.date}`);
      }
      setBrief(data);

      files.forEach(f => URL.revokeObjectURL(f.preview));
      setFiles([]);
      setManualChanges('');
      setUploadExpanded(false);

      setTimeout(() => {
        briefRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    } catch (err) {
      setError(err.message);
      setProgress({ step: 'error', detail: err.message });
    } finally {
      setGenerating(false);
    }
  }

  if (connected === null) {
    return <div className={styles.page} aria-busy="true"><p role="status">Loading...</p></div>;
  }

  if (!connected && !settings?.anthropicConnected) {
    return (
      <div className={styles.page}>
        <div className={styles.empty}>
          <h2>Connect your shop first</h2>
          <Link to="/connect" className={styles.connectLink}>Go to Connect</Link>
        </div>
      </div>
    );
  }

  const shopName = settings?.shopName || 'Your Shop';
  const daysSinceLaunch = settings?.launchDate
    ? Math.floor((Date.now() - new Date(settings.launchDate).getTime()) / 86400000)
    : null;
  const stageLabel = settings?.stage?.replace(/-/g, ' ') || '';
  const showCompactUpload = brief && !uploadExpanded && !generating;
  const isFirstBrief = briefCount === 0 && !brief;

  // Calculate total compression savings
  const totalSavings = files.length > 0
    ? Math.round(files.reduce((sum, f) => sum + (f.originalSize - f.compressedSize), 0) / 1024)
    : 0;

  return (
    <div className={styles.page}>
      {/* Header */}
      <header className={styles.header}>
        <div className={styles.headerLeft}>
          <h1 className={styles.shopName}>{shopName}</h1>
          <div className={styles.headerMeta}>
            {stageLabel && (
              <span className={styles.stagePill}>
                {stageLabel}{daysSinceLaunch != null ? ` · Day ${daysSinceLaunch}` : ''}
              </span>
            )}
            {brief && (
              <span className={styles.lastBrief}>
                Last brief: {new Date(brief.date).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
              </span>
            )}
          </div>
        </div>
        {showCompactUpload && (
          <button className={styles.updateBtn} onClick={() => setUploadExpanded(true)}>
            + New Brief
          </button>
        )}
      </header>

      <AskVela brief={brief} />

      {/* Upload section */}
      {(!brief || uploadExpanded || generating || files.length > 0) && (
        <section className={`${styles.uploadSection} ${brief ? styles.uploadCompact : ''}`} aria-label="Screenshot upload">
          {brief && (
            <div className={styles.uploadHeader}>
              <h2 className={styles.sectionTitle}>Update Today's Brief</h2>
              <button className={styles.collapseBtn} onClick={() => { setUploadExpanded(false); setFiles([]); }} aria-label="Close upload">
                &times;
              </button>
            </div>
          )}
          {!brief && <h2 className={styles.sectionTitle}>Upload Your Screenshots</h2>}

          <GuidedUpload
            files={files}
            setFiles={setFiles}
            onGenerate={handleGenerate}
            generating={generating}
            connected={connected}
            isFirstBrief={isFirstBrief}
          />

          {/* Manual changes */}
          {!generating && (
            <div className={styles.changesSection}>
              <label className={styles.changesLabel}>What changed since your last brief?</label>
              <p className={styles.changesHint}>
                Optional — toggled ads on/off, swapped a hero image, changed prices, added listings, etc.
              </p>
              <textarea
                className={styles.changesInput}
                placeholder="e.g. Toggled off Fertility Tracker and Cycle Tracker ads. Started working on Recipe Collection hero image."
                value={manualChanges}
                onChange={e => setManualChanges(e.target.value)}
                rows={3}
              />
            </div>
          )}

          {/* Compression summary */}
          {totalSavings > 0 && !generating && (
            <p className={styles.compressionNote}>
              Images compressed — saving {totalSavings}KB on upload
            </p>
          )}

          {/* Step-by-step progress */}
          {generating && progress && (
            <div className={styles.loadingState} aria-busy="true" role="status" aria-live="polite">
              <div className={styles.stepIndicator}>
                <StepItem label="Compressing images" done={progress.step !== 'compress'} active={progress.step === 'compress'} />
                <StepItem
                  label={progress.step === 'extract' && progress.current
                    ? `Reading screenshot ${progress.current} of ${progress.total}${progress.cacheHits ? ` (${progress.cacheHits} cached)` : ''}`
                    : 'Reading screenshots'}
                  done={['merge', 'brief', 'done'].includes(progress.step)}
                  active={progress.step === 'extract'}
                />
                <StepItem label="Merging data sources" done={['brief', 'done'].includes(progress.step)} active={progress.step === 'merge'} />
                <StepItem label="Writing your brief" done={progress.step === 'done'} active={progress.step === 'brief'} />
              </div>
            </div>
          )}

          {error && <p className={styles.error} role="alert">{error}</p>}
        </section>
      )}

      {/* Label corrections notice */}
      {labelCorrections.length > 0 && (
        <div className={styles.correctionsNotice} role="status">
          <span className={styles.correctionsIcon}>!</span>
          <div>
            <strong>Heads up</strong> — Vela reclassified some of your screenshots:
            <ul className={styles.correctionsList}>
              {labelCorrections.map((c, i) => (
                <li key={i}>
                  Image {c.imageIndex}: labeled as <em>{c.givenLabel}</em>, actually <em>{c.actualContent}</em>
                </li>
              ))}
            </ul>
          </div>
          <button className={styles.correctionsClose} onClick={() => setLabelCorrections([])} aria-label="Dismiss">&times;</button>
        </div>
      )}

      {/* Today's brief */}
      <section ref={briefRef} aria-label="Today's brief">
        {brief ? (
          <>
            <BriefCard brief={brief} onDismiss={() => {
              const briefId = brief.id;
              setBrief(null);
              apiFetch(`${API}/brief/${briefId}/dismiss`, { method: 'PATCH' }).catch(() => {});
            }} />
            <Link to="/history" className={styles.historyLink}>View all briefs &rarr;</Link>
          </>
        ) : !generating && (
          <div className={styles.placeholder}>
            <p className={styles.placeholderText}>
              Choose your upload context above, add your Etsy screenshots, and generate your first AI brief.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}

function StepItem({ label, done, active }) {
  return (
    <div className={`${styles.step} ${done ? styles.stepDone : ''} ${active ? styles.stepActive : ''}`}>
      <span className={styles.stepIcon}>
        {done ? '\u2713' : active ? '\u21BB' : '\u25CB'}
      </span>
      <span className={styles.stepLabel}>{label}</span>
    </div>
  );
}

export default Dashboard;
