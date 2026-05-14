import { useState, useEffect, useRef, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useDropzone } from 'react-dropzone';
import BriefCard from '../components/BriefCard/BriefCard';
import { API } from '../api';
import styles from './Dashboard.module.css';

const LABEL_OPTIONS = [
  '30-day Ads', '7-day Ads', 'Shop Stats',
  'Traffic Sources', 'Search Terms', 'Listing Stats', 'Other',
];

const LOADING_MESSAGES = [
  'Reading your screenshots...',
  'Analyzing listing performance...',
  'Comparing to your history...',
  'Writing your brief...',
];

function Dashboard() {
  const [connected, setConnected] = useState(null);
  const [settings, setSettings] = useState(null);
  const [files, setFiles] = useState([]); // { file, preview, label }
  const [brief, setBriefState] = useState(() => {
    try {
      const cached = localStorage.getItem('vela-latest-brief');
      if (!cached) return null;
      const parsed = JSON.parse(cached);
      // Only use cache if it's from today
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);
      return new Date(parsed.date) >= todayStart ? parsed : null;
    } catch { return null; }
  });
  const [generating, setGenerating] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState(0);
  const [error, setError] = useState(null);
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
      fetch(`${API}/auth/etsy/status`).then(r => r.json()),
      fetch(`${API}/settings`).then(r => r.json()),
    ]).then(([auth, sett]) => {
      setConnected(auth.connected);
      setSettings(sett);
      // If no cached brief, try loading today's from server
      if (!brief) {
        fetch(`${API}/brief/history`).then(r => r.json()).then(briefs => {
          const todayStart = new Date();
          todayStart.setHours(0, 0, 0, 0);
          const todayBrief = briefs.find(b => new Date(b.date) >= todayStart);
          if (todayBrief) {
            if (sett?.stage) todayBrief.stage = sett.stage;
            setBrief(todayBrief);
          }
        });
      }
    }).catch(() => setConnected(false));
  }, []);

  // Rotate loading messages
  useEffect(() => {
    if (!generating) return;
    setLoadingMsg(0);
    const interval = setInterval(() => {
      setLoadingMsg(i => (i + 1) % LOADING_MESSAGES.length);
    }, 4000);
    return () => clearInterval(interval);
  }, [generating]);

  const onDrop = useCallback((accepted) => {
    const newFiles = accepted.map(file => ({
      file,
      preview: URL.createObjectURL(file),
      label: 'Other',
    }));
    setFiles(prev => [...prev, ...newFiles].slice(0, 6));
    setError(null);
  }, []);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: { 'image/*': ['.png', '.jpg', '.jpeg', '.webp'] },
    maxFiles: 6,
    maxSize: 10 * 1024 * 1024,
    disabled: generating,
  });

  function removeFile(index) {
    setFiles(prev => {
      URL.revokeObjectURL(prev[index].preview);
      return prev.filter((_, i) => i !== index);
    });
  }

  function updateLabel(index, label) {
    setFiles(prev => prev.map((f, i) => i === index ? { ...f, label } : f));
  }

  async function handleGenerate() {
    setGenerating(true);
    setError(null);

    try {
      const formData = new FormData();

      if (files.length > 0) {
        for (const f of files) {
          formData.append('screenshots', f.file);
        }
        formData.append('labels', JSON.stringify(files.map(f => f.label)));
      }

      const res = await fetch(`${API}/brief/generate`, {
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

      // Add stage from settings for badge display
      if (settings?.stage) data.stage = settings.stage;
      setBrief(data);

      // Reset files
      files.forEach(f => URL.revokeObjectURL(f.preview));
      setFiles([]);

      // Scroll to brief
      setTimeout(() => {
        briefRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    } catch (err) {
      setError(err.message);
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

  return (
    <div className={styles.page}>
      {/* Status bar */}
      <header className={styles.statusBar}>
        <div>
          <h1 className={styles.shopName}>{shopName}</h1>
          <div className={styles.statusMeta}>
            {stageLabel && (
              <span className={styles.stagePill}>
                {stageLabel}{daysSinceLaunch != null ? ` \u00B7 Day ${daysSinceLaunch}` : ''}
              </span>
            )}
            {brief && (
              <span className={styles.lastBrief}>
                Last brief: {new Date(brief.date).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Upload zone */}
      <section className={styles.uploadSection} aria-label="Screenshot upload">
        <h2 className={styles.sectionTitle}>Dashboard Screenshots</h2>
        <div
          {...getRootProps()}
          className={`${styles.dropzone} ${isDragActive ? styles.dropzoneActive : ''} ${generating ? styles.dropzoneDisabled : ''}`}
          role="button"
          tabIndex={0}
          aria-label={`Upload screenshots. ${files.length} of 6 selected.`}
          aria-disabled={generating}
        >
          <input {...getInputProps()} aria-label="Choose screenshot files" />
          <p className={styles.dropText}>
            {isDragActive ? 'Drop screenshots here' : 'Drop Etsy dashboard screenshots'}
          </p>
          <p className={styles.dropHint}>PNG, JPG up to 10MB each \u00B7 Max 6 files</p>
        </div>

        {/* Preview grid */}
        {files.length > 0 && (
          <div className={styles.previewGrid}>
            {files.map((f, i) => (
              <div key={i} className={styles.previewCard}>
                <img src={f.preview} alt={`Preview of ${f.file.name}`} className={styles.thumb} />
                <div className={styles.previewInfo}>
                  <span className={styles.fileName}>{f.file.name.length > 20 ? f.file.name.slice(0, 17) + '...' : f.file.name}</span>
                  <select
                    className={styles.labelSelect}
                    value={f.label}
                    onChange={e => updateLabel(i, e.target.value)}
                    aria-label={`Label for ${f.file.name}`}
                  >
                    {LABEL_OPTIONS.map(l => <option key={l} value={l}>{l}</option>)}
                  </select>
                </div>
                <button className={styles.removeBtn} onClick={() => removeFile(i)} aria-label={`Remove ${f.file.name}`}>&times;</button>
              </div>
            ))}
          </div>
        )}

        {/* Generate button / loading state */}
        {generating ? (
          <div className={styles.loadingState} aria-busy="true">
            <div className={styles.progressBar} role="progressbar" aria-label="Generating brief"><div className={styles.progressFill} /></div>
            <p className={styles.loadingMsg} role="status" aria-live="polite">{LOADING_MESSAGES[loadingMsg]}</p>
          </div>
        ) : (
          <button
            className={styles.generateBtn}
            onClick={handleGenerate}
            disabled={files.length === 0 && !connected}
          >
            {files.length > 0
              ? `Generate Brief (${files.length} screenshot${files.length > 1 ? 's' : ''})`
              : 'Generate Brief (API data only)'}
          </button>
        )}

        {error && <p className={styles.error} role="alert">{error}</p>}
      </section>

      {/* Today's brief */}
      <section ref={briefRef} aria-label="Today's brief">
        {brief ? (
          <>
            <BriefCard brief={brief} onDismiss={() => setBrief(null)} />
            <Link to="/history" className={styles.historyLink}>View all briefs &rarr;</Link>
          </>
        ) : (
          <div className={styles.placeholder}>
            <p className={styles.placeholderText}>
              No brief generated today yet.<br />
              Upload your screenshots to get started.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}

export default Dashboard;
