import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import styles from './Dashboard.module.css';

function Dashboard() {
  const [connected, setConnected] = useState(null);
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    fetch('/auth/etsy/status')
      .then(res => res.json())
      .then(data => {
        setConnected(data.connected);
        if (data.connected) {
          return fetch('/shop/overview')
            .then(res => res.json())
            .then(setOverview)
            .catch(err => setError(err.message));
        }
      })
      .catch(() => setConnected(false));
  }, []);

  if (connected === null) {
    return <div className={styles.page}><p>Loading...</p></div>;
  }

  if (!connected) {
    return (
      <div className={styles.page}>
        <div className={styles.empty}>
          <h2>Connect your shop first</h2>
          <Link to="/connect" className={styles.connectLink}>Go to Connect</Link>
        </div>
      </div>
    );
  }

  if (error) {
    return <div className={styles.page}><p className={styles.error}>{error}</p></div>;
  }

  if (!overview) {
    return <div className={styles.page}><p>Loading shop data...</p></div>;
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.shopName}>{overview.shop.name}</h1>
        <p className={styles.meta}>Connected {new Date(overview.connectedAt).toLocaleDateString()}</p>
      </header>

      <div className={styles.stats}>
        <div className={styles.stat}>
          <span className={styles.statValue}>{overview.shop.totalSales}</span>
          <span className={styles.statLabel}>Total Sales</span>
        </div>
        <div className={styles.stat}>
          <span className={styles.statValue}>{overview.shop.reviewCount}</span>
          <span className={styles.statLabel}>Reviews</span>
        </div>
        <div className={styles.stat}>
          <span className={styles.statValue}>{overview.shop.reviewAverage?.toFixed(1) || '—'}</span>
          <span className={styles.statLabel}>Avg Rating</span>
        </div>
        <div className={styles.stat}>
          <span className={styles.statValue}>{overview.shop.numFavorers}</span>
          <span className={styles.statLabel}>Favorers</span>
        </div>
      </div>

      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>Active Listings ({overview.listings.length})</h2>
        <ul className={styles.listings}>
          {overview.listings.map(l => (
            <li key={l.id} className={styles.listing}>
              <span className={styles.listingTitle}>{l.title}</span>
              <span className={styles.listingPrice}>
                {l.price?.amount ? `${(l.price.amount / l.price.divisor).toFixed(2)} ${l.price.currency_code}` : '—'}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <button
        className={styles.briefBtn}
        onClick={() => console.log('Generate brief — coming soon')}
      >
        Generate Today's Brief
      </button>
    </div>
  );
}

export default Dashboard;
