import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { API, apiFetch } from '../api';
import styles from './Connect.module.css';

function Connect() {
  const [connected, setConnected] = useState(null);

  useEffect(() => {
    apiFetch(`${API}/auth/etsy/status`)
      .then(res => res.json())
      .then(data => setConnected(data.connected))
      .catch(() => setConnected(false));
  }, []);

  if (connected === null) {
    return <div className={styles.page} aria-busy="true"><p role="status">Checking connection...</p></div>;
  }

  if (connected) {
    return (
      <div className={styles.page}>
        <div className={styles.card}>
          <p className={styles.success}>Shop connected</p>
          <Link to="/" className={styles.dashboardLink}>Go to Dashboard</Link>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <div className={styles.card}>
        <h1 className={styles.logo}>VELA</h1>
        <h2 className={styles.headline}>Connect your Etsy shop</h2>
        <p className={styles.subtext}>
          Vela needs read access to your shop data to generate your daily brief.
        </p>
        <a href={`${API}/auth/etsy/start`} className={styles.connectBtn}>
          Connect with Etsy
        </a>
      </div>
    </div>
  );
}

export default Connect;
