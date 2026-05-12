import { useState, useEffect, useCallback } from 'react';
import styles from './Tracking.module.css';

function Tracking() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const fetchData = useCallback(() => {
    fetch('/tracking/overview')
      .then(res => {
        if (!res.ok) throw new Error('Failed to load tracking data');
        return res.json();
      })
      .then(setData)
      .catch(err => setError(err.message));
  }, []);

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 60_000);
    return () => clearInterval(interval);
  }, [fetchData]);

  if (error) {
    return <div className={styles.page}><p className={styles.error}>{error}</p></div>;
  }

  if (!data) {
    return (
      <div className={styles.page}>
        <div className={`${styles.skeleton} ${styles.skeletonWide}`} />
        <div className={styles.panel}>
          <div className={`${styles.skeleton} ${styles.skeletonMed}`} />
          <div className={`${styles.skeleton} ${styles.skeletonShort}`} />
          <div className={`${styles.skeleton} ${styles.skeletonShort}`} />
        </div>
        <div className={styles.panel}>
          <div className={`${styles.skeleton} ${styles.skeletonMed}`} />
          <div className={`${styles.skeleton} ${styles.skeletonWide}`} />
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>
        Tracking
        {data.shopPulse.stage && (
          <span className={styles.stageBadge}>{data.shopPulse.stage.replace(/-/g, ' ')}</span>
        )}
      </h1>
      <p className={styles.subtitle}>
        Day {data.shopPulse.daysSinceLaunch} since launch
        {data.shopPulse.lastBriefDate && ` · Last brief ${new Date(data.shopPulse.lastBriefDate).toLocaleDateString()}`}
      </p>

      <ShopPulse pulse={data.shopPulse} />
      <ListingPulse listings={data.listingPulse} />
      <ExperimentLog experiments={data.experiments} onRefresh={fetchData} />
      <MilestoneTracker milestones={data.milestones} />
    </div>
  );
}

function ShopPulse({ pulse }) {
  return (
    <div className={styles.panel}>
      <h2 className={styles.panelTitle}>Shop Pulse</h2>
      <div className={styles.pulseGrid}>
        <PulseItem label="Visits (30d)" value={pulse.visits30d || '—'} />
        <PulseItem label="Ad Impressions" value={pulse.adImpressions30d?.toLocaleString() || '—'} />
        <PulseItem label="Ad Clicks" value={pulse.adClicks30d || '—'} />
        <PulseItem label="Blended CTR" value={pulse.blendedCTR || '—'} />
        <PulseItem label="Warm Leads" value={pulse.warmLeads || '—'} />
        <PulseItem label="Sales" value={pulse.sales || 0} />
      </div>
    </div>
  );
}

function PulseItem({ label, value }) {
  return (
    <div className={styles.pulseItem}>
      <span className={styles.pulseValue}>{value}</span>
      <span className={styles.pulseLabel}>{label}</span>
    </div>
  );
}

function ListingPulse({ listings }) {
  if (!listings.length) return null;

  const trendIcon = (trend) => {
    if (trend === 'up') return <span className={styles.trendIcon} title="Trending up">&#9650;</span>;
    if (trend === 'down') return <span className={styles.trendIcon} title="Trending down">&#9660;</span>;
    return null;
  };

  return (
    <div className={styles.panel}>
      <h2 className={styles.panelTitle}>Listing Pulse</h2>
      <table className={styles.listingTable}>
        <thead>
          <tr>
            <th>Listing</th>
            <th>CTR</th>
            <th>Signal</th>
          </tr>
        </thead>
        <tbody>
          {listings.map(l => (
            <tr key={l.name}>
              <td>{l.name}</td>
              <td>
                {l.ctr > 0 ? `${l.ctr}%` : '—'}
                {trendIcon(l.trend)}
              </td>
              <td>
                <span className={`${styles.signalDot} ${styles[l.signal]}`} />
                {l.signal}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ExperimentLog({ experiments, onRefresh }) {
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ type: 'hero_swap', listing: '', description: '' });
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.listing.trim() || !form.description.trim()) return;
    setSubmitting(true);
    try {
      const res = await fetch('/tracking/experiment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (!res.ok) throw new Error('Failed to add experiment');
      setForm({ type: 'hero_swap', listing: '', description: '' });
      setShowForm(false);
      onRefresh();
    } catch (err) {
      console.error(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className={styles.panel}>
      <h2 className={styles.panelTitle}>Experiment Log</h2>
      <ul className={styles.expList}>
        {experiments.map(exp => (
          <li key={exp.id} className={styles.expItem}>
            <div className={styles.expHeader}>
              <span className={styles.expType}>{exp.type.replace(/_/g, ' ')}</span>
              <span className={styles.expDate}>{exp.date}</span>
            </div>
            <div className={styles.expListing}>{exp.listing}</div>
            <div className={styles.expDesc}>{exp.description}</div>
            {exp.result && (
              <div className={styles.expResult}>
                {exp.result}
                {exp.confirmed && <span className={styles.expConfirmed}>Confirmed</span>}
              </div>
            )}
          </li>
        ))}
      </ul>

      {!showForm ? (
        <button className={styles.addBtn} onClick={() => setShowForm(true)} style={{ marginTop: '1rem' }}>
          + Log Experiment
        </button>
      ) : (
        <form className={styles.addForm} onSubmit={handleSubmit}>
          <select value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value }))}>
            <option value="hero_swap">Hero Swap</option>
            <option value="title_test">Title Test</option>
            <option value="tag_change">Tag Change</option>
            <option value="price_test">Price Test</option>
            <option value="new_listing">New Listing</option>
            <option value="other">Other</option>
          </select>
          <input
            placeholder="Listing name"
            value={form.listing}
            onChange={e => setForm(f => ({ ...f, listing: e.target.value }))}
          />
          <input
            className={styles.descInput}
            placeholder="What did you change?"
            value={form.description}
            onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
          />
          <button type="submit" className={styles.addBtn} disabled={submitting}>
            {submitting ? 'Saving...' : 'Save Experiment'}
          </button>
        </form>
      )}
    </div>
  );
}

function MilestoneTracker({ milestones }) {
  return (
    <div className={styles.panel}>
      <h2 className={styles.panelTitle}>Milestones</h2>
      <div className={styles.timeline}>
        {milestones.map(m => {
          const cls = m.current ? 'current' : m.achieved ? 'achieved' : '';
          return (
            <div key={m.id} className={`${styles.milestone} ${cls ? styles[cls] : ''}`}>
              <span className={styles.milestoneDot} />
              <span className={styles.milestoneLabel}>{m.label}</span>
              {m.achievedAt && (
                <span className={styles.milestoneDate}>
                  {new Date(m.achievedAt).toLocaleDateString()}
                </span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default Tracking;
