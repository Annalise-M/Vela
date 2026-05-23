import { useState, useEffect } from 'react';
import BriefCard from '../components/BriefCard/BriefCard';
import { API, apiFetch } from '../api';
import styles from './History.module.css';

function History() {
  const [briefs, setBriefs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(null);

  useEffect(() => {
    apiFetch(`${API}/brief/history?includeDismissed=true`)
      .then(res => res.json())
      .then(setBriefs)
      .catch(() => setBriefs([]))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className={styles.page} aria-busy="true"><p role="status">Loading history...</p></div>;
  }

  if (briefs.length === 0) {
    return (
      <div className={styles.page}>
        <div className={styles.empty}>
          <h2>No briefs yet</h2>
          <p className={styles.emptyText}>Generate your first daily brief from the Dashboard.</p>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Brief History</h1>
      {expanded ? (
        <>
          <button className={styles.backBtn} onClick={() => setExpanded(null)} aria-label="Back to brief list">Back to list</button>
          <BriefCard brief={expanded} />
        </>
      ) : (
        <ul className={styles.list} role="list">
          {briefs.map(b => (
            <li key={b.id} className={`${styles.item} ${b.dismissed ? styles.dismissed : ''}`} onClick={() => setExpanded(b)} onKeyDown={e => e.key === 'Enter' && setExpanded(b)} tabIndex={0} role="button" aria-label={`View brief: ${b.headline}`}>
              <span className={styles.itemDate}>
                {new Date(b.date).toLocaleDateString('en-US', {
                  weekday: 'short', month: 'short', day: 'numeric',
                })}
              </span>
              <span className={styles.itemHeadline}>{b.headline}</span>
              <span className={styles.itemSources}>
                {b.dataSources.etsyApi && 'API'}
                {b.dataSources.etsyApi && b.dataSources.screenshot && ' + '}
                {b.dataSources.screenshot && 'Screenshot'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default History;
