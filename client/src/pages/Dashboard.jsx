import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import ScreenshotUpload from '../components/ScreenshotUpload/ScreenshotUpload';
import DailyBrief from '../components/DailyBrief/DailyBrief';
import styles from './Dashboard.module.css';

function Dashboard() {
  const [connected, setConnected] = useState(null);
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [brief, setBrief] = useState(null);
  const [generating, setGenerating] = useState(false);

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

  async function handleGenerateBrief() {
    setGenerating(true);
    try {
      const res = await fetch('/brief/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ screenshotAnalysis: analysis }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to generate brief');
      setBrief(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setGenerating(false);
    }
  }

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
        <h2 className={styles.sectionTitle}>Upload Dashboard Screenshot</h2>
        <p className={styles.sectionDesc}>
          Drop a screenshot from your Etsy Stats, Ads, or Search Analytics page.
          Claude will extract the data the API can't access.
        </p>
        <ScreenshotUpload onAnalysis={setAnalysis} />
      </section>

      {analysis && <AnalysisResults data={analysis} />}

      <button
        className={`${styles.briefBtn} ${generating ? styles.briefBtnDisabled : ''}`}
        onClick={handleGenerateBrief}
        disabled={generating}
      >
        {generating ? 'Generating brief...' : `Generate Today's Brief${analysis ? '' : ' (API data only)'}`}
      </button>

      {brief && <DailyBrief brief={brief} onClose={() => setBrief(null)} />}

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
    </div>
  );
}

function AnalysisResults({ data }) {
  if (data.error) {
    return <p className={styles.error}>{data.error}</p>;
  }

  return (
    <section className={styles.section}>
      <h2 className={styles.sectionTitle}>
        Screenshot Analysis
        {data.screenshotType && <span className={styles.badge}>{data.screenshotType}</span>}
      </h2>
      {data.dateRange && <p className={styles.sectionDesc}>Period: {data.dateRange}</p>}

      {data.traffic && (
        <div className={styles.analysisCard}>
          <h3 className={styles.cardTitle}>Traffic</h3>
          <div className={styles.analysisGrid}>
            {data.traffic.totalVisits != null && <Metric label="Visits" value={data.traffic.totalVisits} />}
            {data.traffic.totalViews != null && <Metric label="Views" value={data.traffic.totalViews} />}
          </div>
          {data.traffic.sources?.length > 0 && (
            <ul className={styles.sourceList}>
              {data.traffic.sources.map((s, i) => (
                <li key={i} className={styles.sourceItem}>
                  <span>{s.source}</span>
                  <span>{s.visits} visits ({s.percentage}%)</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {data.adsPerformance && (
        <div className={styles.analysisCard}>
          <h3 className={styles.cardTitle}>Etsy Ads</h3>
          <div className={styles.analysisGrid}>
            {data.adsPerformance.totalSpend != null && <Metric label="Spend" value={`$${data.adsPerformance.totalSpend}`} />}
            {data.adsPerformance.clicks != null && <Metric label="Clicks" value={data.adsPerformance.clicks} />}
            {data.adsPerformance.ctr != null && <Metric label="CTR" value={`${data.adsPerformance.ctr}%`} />}
            {data.adsPerformance.roas != null && <Metric label="ROAS" value={`${data.adsPerformance.roas}x`} />}
            {data.adsPerformance.revenue != null && <Metric label="Revenue" value={`$${data.adsPerformance.revenue}`} />}
          </div>
        </div>
      )}

      {data.revenue && (
        <div className={styles.analysisCard}>
          <h3 className={styles.cardTitle}>Revenue {data.revenue.period && `(${data.revenue.period})`}</h3>
          <div className={styles.analysisGrid}>
            {data.revenue.total != null && <Metric label="Total" value={`$${data.revenue.total}`} />}
            {data.revenue.orders != null && <Metric label="Orders" value={data.revenue.orders} />}
            {data.revenue.averageOrderValue != null && <Metric label="Avg Order" value={`$${data.revenue.averageOrderValue}`} />}
          </div>
        </div>
      )}

      {data.searchTerms?.length > 0 && (
        <div className={styles.analysisCard}>
          <h3 className={styles.cardTitle}>Search Terms</h3>
          <ul className={styles.searchTerms}>
            {data.searchTerms.map((t, i) => (
              <li key={i} className={styles.searchTerm}>
                <span className={styles.termText}>{t.term}</span>
                <span className={styles.termMeta}>
                  {t.impressions != null && `${t.impressions} imp`}
                  {t.clicks != null && ` · ${t.clicks} clicks`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {data.conversion && (
        <div className={styles.analysisCard}>
          <h3 className={styles.cardTitle}>Conversion</h3>
          <div className={styles.analysisGrid}>
            {data.conversion.visitToOrderRate != null && <Metric label="Visit to Order" value={`${data.conversion.visitToOrderRate}%`} />}
            {data.conversion.addToCartRate != null && <Metric label="Add to Cart" value={`${data.conversion.addToCartRate}%`} />}
          </div>
        </div>
      )}

      {data.rawNotes && (
        <p className={styles.rawNotes}>{data.rawNotes}</p>
      )}
    </section>
  );
}

function Metric({ label, value }) {
  return (
    <div className={styles.metric}>
      <span className={styles.metricValue}>{value}</span>
      <span className={styles.metricLabel}>{label}</span>
    </div>
  );
}

export default Dashboard;
