import { useState, useEffect, useCallback } from 'react';
import { API, apiFetch } from '../api';
import TrendChart from '../components/TrendChart/TrendChart';
import Sparkline from '../components/Sparkline/Sparkline';
import styles from './Tracking.module.css';

const MILESTONE_DESCRIPTIONS = {
  shop_launched: 'The journey begins',
  first_impression: 'Etsy is showing you',
  first_favorite: 'Someone wants this',
  first_sale: 'Revenue unlocked',
  first_review: 'Trust unlocked',
  ten_sales: 'Momentum building',
  first_repeat: 'You have fans',
  fifty_sales: 'Scaling begins',
  first_niche: 'The playbook expands',
};

const EXP_TYPE_OPTIONS = [
  { value: 'all', label: 'All' },
  { value: 'hero_swap', label: 'Hero Swap' },
  { value: 'seo_update', label: 'SEO Update' },
  { value: 'ad_toggle', label: 'Ad Toggle' },
  { value: 'price_test', label: 'Price Change' },
  { value: 'title_test', label: 'Title Test' },
  { value: 'tag_change', label: 'Tag Change' },
  { value: 'new_listing', label: 'New Listing' },
  { value: 'other', label: 'Other' },
];

function Tracking() {
  const [data, setData] = useState(null);
  const [memory, setMemory] = useState(null);
  const [trendData, setTrendData] = useState(null);
  const [selectedListing, setSelectedListing] = useState(null);
  const [listingDetail, setListingDetail] = useState(null);
  const [error, setError] = useState(null);

  const fetchData = useCallback(() => {
    apiFetch(`${API}/tracking/overview`)
      .then(res => {
        if (!res.ok) throw new Error('Failed to load tracking data');
        return res.json();
      })
      .then(setData)
      .catch(err => setError(err.message));
    apiFetch(`${API}/tracking/memory`)
      .then(res => res.ok ? res.json() : null)
      .then(setMemory)
      .catch(() => {});
    apiFetch(`${API}/tracking/history`)
      .then(res => res.ok ? res.json() : [])
      .then(setTrendData)
      .catch(() => setTrendData([]));
  }, []);

  useEffect(() => {
    fetchData();
    const interval = setInterval(fetchData, 60_000);
    return () => clearInterval(interval);
  }, [fetchData]);

  function handleSelectListing(name) {
    setSelectedListing(name);
    setListingDetail(null);
    apiFetch(`${API}/tracking/listing/${encodeURIComponent(name)}`)
      .then(res => res.ok ? res.json() : null)
      .then(setListingDetail)
      .catch(() => setListingDetail(null));
  }

  if (error) {
    return <div className={styles.page}><p className={styles.error} role="alert">{error}</p></div>;
  }

  if (!data) {
    return (
      <div className={styles.page} aria-busy="true">
        <p className="sr-only" role="status">Loading tracking data...</p>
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
        {data.shopPulse.lastBriefDate && ` \u00B7 Last brief ${new Date(data.shopPulse.lastBriefDate).toLocaleDateString()}`}
      </p>

      {data.goals && (data.goals.salesGoal || data.goals.visitsGoal) && (
        <GoalProgress goals={data.goals} />
      )}

      <ShopPulse pulse={data.shopPulse} />

      <section className={styles.panel} aria-label="Trends">
        <h2 className={styles.panelTitle}>Trends</h2>
        <TrendChart data={trendData} />
      </section>

      {selectedListing ? (
        <ListingDetail
          detail={listingDetail}
          name={selectedListing}
          onBack={() => { setSelectedListing(null); setListingDetail(null); }}
        />
      ) : (
        <ListingPulse listings={data.listingPulse} onSelect={handleSelectListing} />
      )}
      <ExperimentLog experiments={data.experiments} onRefresh={fetchData} />
      <CompetitorAnalysis listings={data.listingPulse} />
      <MilestoneTracker milestones={data.milestones} warmLeads={data.shopPulse.warmLeads} />
      <MemoryInsights memory={memory} />
    </div>
  );
}

function GoalProgress({ goals }) {
  const { salesGoal, goalDate, visitsGoal, currentSales, currentVisits } = goals;

  const daysLeft = goalDate
    ? Math.ceil((new Date(goalDate) - Date.now()) / 86400000)
    : null;

  return (
    <section className={styles.panel} aria-label="Goals">
      <h2 className={styles.panelTitle}>Goals</h2>
      <div className={styles.goalGrid}>
        {salesGoal && (
          <GoalCard
            label="Sales"
            current={currentSales}
            target={salesGoal}
            color="#c97b5a"
          />
        )}
        {visitsGoal && (
          <GoalCard
            label="Monthly Visits"
            current={currentVisits}
            target={visitsGoal}
            color="#7a9e7e"
          />
        )}
        {goalDate && daysLeft != null && (
          <div className={styles.goalCard}>
            <span className={styles.goalLabel}>Target Date</span>
            <span className={styles.goalValue}>
              {new Date(goalDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
            </span>
            <span className={styles.goalHint}>
              {daysLeft > 0 ? `${daysLeft} days left` : 'Target reached'}
            </span>
          </div>
        )}
      </div>
    </section>
  );
}

function GoalCard({ label, current, target, color }) {
  const pct = Math.min((current / target) * 100, 100);
  return (
    <div className={styles.goalCard}>
      <span className={styles.goalLabel}>{label}</span>
      <span className={styles.goalValue}>{current} / {target}</span>
      <div
        className={styles.goalBar}
        role="progressbar"
        aria-valuenow={current}
        aria-valuemin={0}
        aria-valuemax={target}
        aria-label={`${label}: ${current} of ${target}`}
      >
        <div
          className={styles.goalBarFill}
          style={{ width: `${pct}%`, background: color }}
        />
      </div>
      <span className={styles.goalPct}>{Math.round(pct)}%</span>
    </div>
  );
}

function ShopPulse({ pulse }) {
  return (
    <section className={styles.panel} aria-label="Shop Pulse">
      <h2 className={styles.panelTitle}>Shop Pulse</h2>
      <div className={styles.pulseGrid}>
        <PulseItem label="Visits (30d)" value={pulse.visits30d || '\u2014'} />
        <PulseItem label="Ad Impressions" value={pulse.adImpressions30d?.toLocaleString() || '\u2014'} />
        <PulseItem label="Ad Clicks" value={pulse.adClicks30d || '\u2014'} />
        <PulseItem label="Blended CTR" value={pulse.blendedCTR || '\u2014'} />
        <PulseItem label="Warm Leads" value={pulse.warmLeads || '\u2014'} />
        <PulseItem label="Sales" value={pulse.sales || 0} />
      </div>
    </section>
  );
}

function PulseItem({ label, value }) {
  return (
    <div className={styles.pulseItem} role="group" aria-label={label}>
      <span className={styles.pulseValue} aria-label={`${label}: ${value}`}>{value}</span>
      <span className={styles.pulseLabel}>{label}</span>
    </div>
  );
}

function ListingPulse({ listings, onSelect }) {
  if (!listings.length) return null;

  const trendIcon = (trend) => {
    if (trend === 'up') return <span className={styles.trendIcon} aria-label="Trending up">&#9650;</span>;
    if (trend === 'down') return <span className={styles.trendIcon} aria-label="Trending down">&#9660;</span>;
    return null;
  };

  return (
    <section className={styles.panel} aria-label="Listing Pulse">
      <h2 className={styles.panelTitle}>Listing Pulse</h2>
      <table className={styles.listingTable} aria-label="Listing performance">
        <thead>
          <tr>
            <th>Listing</th>
            <th>Trend</th>
            <th>CTR</th>
            <th>Signal</th>
          </tr>
        </thead>
        <tbody>
          {listings.map(l => (
            <tr
              key={l.name}
              className={styles.listingRow}
              onClick={() => onSelect(l.name)}
              onKeyDown={e => e.key === 'Enter' && onSelect(l.name)}
              tabIndex={0}
              role="button"
              aria-label={`View details for ${l.name}`}
            >
              <td>{l.name}</td>
              <td>
                <Sparkline
                  data={l.history}
                  color={l.signal === 'strong' ? '#7a9e7e' : l.signal === 'watch' ? '#e6a817' : '#8a8a8a'}
                />
              </td>
              <td>
                {l.ctr > 0 ? `${l.ctr}%` : '\u2014'}
                {trendIcon(l.trend)}
              </td>
              <td>
                <span className={`${styles.signalDot} ${styles[l.signal]}`} aria-hidden="true" />
                {l.signal}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function ExperimentLog({ experiments, onRefresh }) {
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ type: 'hero_swap', listing: '', description: '' });
  const [submitting, setSubmitting] = useState(false);
  const [resultId, setResultId] = useState(null);
  const [resultForm, setResultForm] = useState({ result: '', ctrBefore: '', ctrAfter: '' });
  const [filter, setFilter] = useState('all');

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.listing.trim() || !form.description.trim()) return;
    setSubmitting(true);
    try {
      const res = await apiFetch(`${API}/tracking/experiment`, {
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

  async function handleSaveResult(expId) {
    setSubmitting(true);
    try {
      const body = {
        result: resultForm.result,
        confirmed: true,
        ctrBefore: resultForm.ctrBefore ? parseFloat(resultForm.ctrBefore) : null,
        ctrAfter: resultForm.ctrAfter ? parseFloat(resultForm.ctrAfter) : null,
      };
      const res = await apiFetch(`${API}/tracking/experiment/${expId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error('Failed to save result');
      setResultId(null);
      setResultForm({ result: '', ctrBefore: '', ctrAfter: '' });
      onRefresh();
    } catch (err) {
      console.error(err);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(expId) {
    if (!window.confirm("Delete this experiment? This can't be undone.")) return;
    try {
      const res = await apiFetch(`${API}/tracking/experiment/${expId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to delete');
      onRefresh();
    } catch (err) {
      console.error(err);
    }
  }

  const ctrImprovement = (before, after) => {
    const b = parseFloat(before);
    const a = parseFloat(after);
    if (!b || !a || b === 0) return null;
    return Math.round(((a - b) / b) * 100);
  };

  const filtered = filter === 'all' ? experiments : experiments.filter(e => e.type === filter);

  return (
    <section className={styles.panel} aria-label="Experiment Log">
      <h2 className={styles.panelTitle}>Experiment Log</h2>

      {/* Filter bar */}
      <div className={styles.filterBar} role="toolbar" aria-label="Filter experiments">
        {EXP_TYPE_OPTIONS.map(opt => (
          <button
            key={opt.value}
            className={`${styles.filterPill} ${filter === opt.value ? styles.filterActive : ''}`}
            onClick={() => setFilter(opt.value)}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <ul className={styles.expList}>
        {filtered.map(exp => (
          <li key={exp.id} className={styles.expItem}>
            <div className={styles.expHeader}>
              <span className={styles.expType}>{exp.type.replace(/_/g, ' ')}</span>
              <div className={styles.expHeaderRight}>
                <span className={styles.expDate}>{exp.date}</span>
                <button className={styles.deleteBtn} onClick={() => handleDelete(exp.id)} aria-label={`Delete experiment: ${exp.description}`}>&times;</button>
              </div>
            </div>
            <div className={styles.expListing}>{exp.listing}</div>
            <div className={styles.expDesc}>
              {exp.description?.startsWith('[Auto-detected]') && (
                <span className={styles.autoDetectedBadge}>AUTO-DETECTED</span>
              )}
              {exp.description?.replace(/^\[Auto-detected\]\s*/, '')}
            </div>

            {/* Result display */}
            {exp.result && (
              <div className={styles.expResult}>
                {exp.result}
                {exp.confirmed && <span className={styles.expConfirmedBadge}>Confirmed</span>}
                {exp.ctrBefore != null && exp.ctrAfter != null && (
                  <span className={styles.ctrBadge}>
                    CTR: {exp.ctrBefore}% &rarr; {exp.ctrAfter}%
                    {(() => {
                      const pct = ctrImprovement(exp.ctrBefore, exp.ctrAfter);
                      return pct != null ? ` (${pct > 0 ? '+' : ''}${pct}%)` : '';
                    })()}
                  </span>
                )}
              </div>
            )}

            {/* Add result button */}
            {!exp.result && resultId !== exp.id && (
              <button
                className={styles.addResultBtn}
                onClick={() => {
                  setResultId(exp.id);
                  setResultForm({ result: '', ctrBefore: '', ctrAfter: '' });
                }}
              >
                + Add result
              </button>
            )}

            {/* Inline result form */}
            {resultId === exp.id && (
              <div className={styles.resultForm}>
                <textarea
                  className={styles.resultTextarea}
                  rows={4}
                  placeholder="What happened? Did it work as expected?"
                  value={resultForm.result}
                  onChange={e => setResultForm(f => ({ ...f, result: e.target.value }))}
                />
                <div className={styles.ctrRow}>
                  <div className={styles.ctrField}>
                    <label className={styles.ctrLabel}>CTR Before</label>
                    <input
                      type="number"
                      step="0.1"
                      placeholder="e.g. 0.8"
                      className={styles.ctrInput}
                      value={resultForm.ctrBefore}
                      onChange={e => setResultForm(f => ({ ...f, ctrBefore: e.target.value }))}
                    />
                  </div>
                  <div className={styles.ctrField}>
                    <label className={styles.ctrLabel}>CTR After</label>
                    <input
                      type="number"
                      step="0.1"
                      placeholder="e.g. 1.5"
                      className={styles.ctrInput}
                      value={resultForm.ctrAfter}
                      onChange={e => setResultForm(f => ({ ...f, ctrAfter: e.target.value }))}
                    />
                  </div>
                  {resultForm.ctrBefore && resultForm.ctrAfter && (() => {
                    const pct = ctrImprovement(resultForm.ctrBefore, resultForm.ctrAfter);
                    return pct != null ? (
                      <span className={styles.ctrPreview}>{pct > 0 ? '+' : ''}{pct}% improvement</span>
                    ) : null;
                  })()}
                </div>
                <div className={styles.resultActions}>
                  <button
                    className={styles.addBtn}
                    onClick={() => handleSaveResult(exp.id)}
                    disabled={!resultForm.result.trim() || submitting}
                  >
                    {submitting ? 'Saving...' : 'Save Result'}
                  </button>
                  <button className={styles.cancelBtn} onClick={() => setResultId(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>

      {filtered.length === 0 && (
        <p className={styles.emptyFilter}>No experiments match this filter.</p>
      )}

      {!showForm ? (
        <button className={styles.addBtn} onClick={() => setShowForm(true)} style={{ marginTop: '1rem' }}>
          + Log Experiment
        </button>
      ) : (
        <form className={styles.addForm} onSubmit={handleSubmit} aria-label="Add new experiment">
          <label className="sr-only" htmlFor="exp-type">Experiment type</label>
          <select id="exp-type" value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value }))}>
            {EXP_TYPE_OPTIONS.filter(o => o.value !== 'all').map(o => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
          <label className="sr-only" htmlFor="exp-listing">Listing name</label>
          <input
            id="exp-listing"
            placeholder="Listing name"
            value={form.listing}
            onChange={e => setForm(f => ({ ...f, listing: e.target.value }))}
          />
          <label className="sr-only" htmlFor="exp-desc">Description</label>
          <input
            id="exp-desc"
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
    </section>
  );
}

function CompetitorAnalysis({ listings }) {
  const [url, setUrl] = useState('');
  const [analysis, setAnalysis] = useState(null);
  const [loading, setLoading] = useState(false);

  async function handleAnalyze(e) {
    e.preventDefault();
    if (!url.trim() || loading) return;
    setLoading(true);
    setAnalysis(null);
    try {
      const res = await apiFetch(`${API}/tracking/competitor-analyze`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          competitorUrl: url.trim(),
          myListings: listings.map(l => ({ name: l.name, ctr: l.ctr, signal: l.signal })),
        }),
      });
      const data = await res.json();
      setAnalysis(data.analysis || data.error);
    } catch {
      setAnalysis('Failed to analyze. Try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className={styles.panel} aria-label="Competitor Analysis">
      <h2 className={styles.panelTitle}>Competitor Analysis</h2>
      <form className={styles.competitorForm} onSubmit={handleAnalyze}>
        <label className="sr-only" htmlFor="competitor-url">Competitor listing URL</label>
        <input
          id="competitor-url"
          className={styles.competitorInput}
          value={url}
          onChange={e => setUrl(e.target.value)}
          placeholder="Paste an Etsy listing URL..."
          type="url"
        />
        <button className={styles.competitorBtn} type="submit" disabled={loading || !url.trim()}>
          {loading ? 'Analyzing...' : 'Analyze'}
        </button>
      </form>
      {loading && <p className={styles.loadingText} role="status">Analyzing competitor listing...</p>}
      {analysis && (
        <div className={styles.competitorResult}>
          {analysis.split('\n').map((line, i) => {
            if (line.startsWith('**') && line.endsWith('**')) {
              return <h4 key={i} className={styles.seoHeading}>{line.replace(/\*\*/g, '')}</h4>;
            }
            if (line.startsWith('- ') || line.startsWith('* ')) {
              return <p key={i} className={styles.seoBullet}>{line.replace(/^[-*]\s/, '')}</p>;
            }
            if (line.match(/^\d+\.\s/)) {
              return <p key={i} className={styles.seoBullet}>{line}</p>;
            }
            if (line.trim()) {
              return <p key={i} className={styles.seoText}>{line}</p>;
            }
            return null;
          })}
        </div>
      )}
    </section>
  );
}

function MilestoneTracker({ milestones, warmLeads }) {
  const achieved = milestones.filter(m => m.achieved).length;
  const total = milestones.length;
  const current = milestones.find(m => m.current);

  return (
    <section className={styles.panel} aria-label="Milestones">
      <h2 className={styles.panelTitle}>Milestones</h2>

      {/* Progress bar */}
      <div className={styles.milestoneProgress}>
        <div className={styles.milestoneProgressBar} role="progressbar" aria-valuenow={achieved} aria-valuemin={0} aria-valuemax={total} aria-label={`${achieved} of ${total} milestones achieved`}>
          <div className={styles.milestoneProgressFill} style={{ width: `${(achieved / total) * 100}%` }} />
        </div>
        <span className={styles.milestoneProgressLabel}>{achieved} of {total} milestones</span>
      </div>

      <div className={styles.timeline} role="list">
        {milestones.map(m => {
          const cls = m.current ? 'current' : m.achieved ? 'achieved' : '';
          const desc = MILESTONE_DESCRIPTIONS[m.id] || '';
          return (
            <div key={m.id} className={`${styles.milestone} ${cls ? styles[cls] : ''}`} role="listitem">
              <span className={styles.milestoneDot} aria-hidden="true" />
              <div className={styles.milestoneContent}>
                <div className={styles.milestoneRow}>
                  <span className={styles.milestoneLabel}>{m.label}</span>
                  {m.current && <span className={styles.youAreHere}>You are here</span>}
                  {m.achievedAt && (
                    <span className={styles.milestoneDate}>
                      {new Date(m.achievedAt).toLocaleDateString()}
                    </span>
                  )}
                </div>
                {desc && <span className={styles.milestoneDesc}>{desc}</span>}
                {m.current && warmLeads > 0 && (
                  <p className={styles.milestoneMotivation}>
                    {warmLeads} warm lead{warmLeads > 1 ? 's' : ''} in your pipeline. FANFAV15 is active and sending. One motivated buyer away.
                  </p>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function ListingDetail({ detail, name, onBack }) {
  const [seo, setSeo] = useState(null);
  const [seoLoading, setSeoLoading] = useState(false);

  async function handleSeoSuggest() {
    setSeoLoading(true);
    try {
      const res = await apiFetch(`${API}/tracking/seo-suggest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ listingName: name }),
      });
      const data = await res.json();
      setSeo(data.suggestions || data.error);
    } catch {
      setSeo('Failed to generate suggestions. Try again.');
    } finally {
      setSeoLoading(false);
    }
  }

  return (
    <section className={styles.panel} aria-label={`${name} details`}>
      <button className={styles.backBtn} onClick={onBack} aria-label="Back to Listing Pulse">
        &larr; Back to Listing Pulse
      </button>
      <h2 className={styles.panelTitle}>{name}</h2>

      {!detail ? (
        <p className={styles.loadingText} role="status">Loading listing data...</p>
      ) : (
        <>
          {/* CTR History Chart */}
          {detail.history.length >= 2 ? (
            <div className={styles.detailSection}>
              <h3 className={styles.detailSubtitle}>CTR Over Time</h3>
              <TrendChart data={detail.history.map(h => ({
                date: h.date,
                ctr: h.ctr,
              }))} metrics={[{ key: 'ctr', label: 'CTR %', color: '#c97b5a' }]} />
            </div>
          ) : (
            <p className={styles.detailEmpty}>Not enough CTR history yet for this listing.</p>
          )}

          {/* SEO Assistant */}
          <div className={styles.detailSection}>
            <h3 className={styles.detailSubtitle}>SEO Assistant</h3>
            {!seo && !seoLoading && (
              <button className={styles.seoBtn} onClick={handleSeoSuggest}>
                Get SEO Suggestions
              </button>
            )}
            {seoLoading && <p className={styles.loadingText} role="status">Analyzing listing...</p>}
            {seo && (
              <div className={styles.seoResult}>
                {seo.split('\n').map((line, i) => {
                  if (line.startsWith('**') && line.endsWith('**')) {
                    return <h4 key={i} className={styles.seoHeading}>{line.replace(/\*\*/g, '')}</h4>;
                  }
                  if (line.startsWith('- ') || line.startsWith('* ')) {
                    return <p key={i} className={styles.seoBullet}>{line.replace(/^[-*]\s/, '')}</p>;
                  }
                  if (line.match(/^\d+\.\s/)) {
                    return <p key={i} className={styles.seoBullet}>{line}</p>;
                  }
                  if (line.trim()) {
                    return <p key={i} className={styles.seoText}>{line}</p>;
                  }
                  return null;
                })}
                <button className={styles.seoRefresh} onClick={() => { setSeo(null); handleSeoSuggest(); }}>
                  Regenerate
                </button>
              </div>
            )}
          </div>

          {/* Experiments */}
          <div className={styles.detailSection}>
            <h3 className={styles.detailSubtitle}>
              Experiments ({detail.experiments.length})
            </h3>
            {detail.experiments.length === 0 ? (
              <p className={styles.detailEmpty}>No experiments logged for this listing.</p>
            ) : (
              <ul className={styles.expList}>
                {detail.experiments.map(e => (
                  <li key={e.id} className={styles.expItem}>
                    <div className={styles.expHeader}>
                      <span className={styles.expType}>{e.type.replace(/_/g, ' ')}</span>
                      <span className={styles.expDate}>{e.date}</span>
                    </div>
                    <div className={styles.expDesc}>
                      {e.description?.startsWith('[Auto-detected]') && (
                        <span className={styles.autoDetectedBadge}>AUTO-DETECTED</span>
                      )}
                      {e.description?.replace(/^\[Auto-detected\]\s*/, '')}
                    </div>
                    {e.result && (
                      <div className={styles.expResult}>
                        {e.result}
                        {e.ctrBefore != null && e.ctrAfter != null && (
                          <span className={styles.ctrBadge}>
                            CTR: {e.ctrBefore}% &rarr; {e.ctrAfter}%
                          </span>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Brief Mentions */}
          <div className={styles.detailSection}>
            <h3 className={styles.detailSubtitle}>
              Brief Mentions ({detail.mentions.length})
            </h3>
            {detail.mentions.length === 0 ? (
              <p className={styles.detailEmpty}>This listing hasn't been mentioned in any briefs yet.</p>
            ) : (
              <ul className={styles.mentionList}>
                {detail.mentions.map(m => (
                  <li key={m.id} className={styles.mentionItem}>
                    <span className={styles.mentionDate}>
                      {new Date(m.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                    </span>
                    <span className={styles.mentionHeadline}>{m.headline}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function MemoryInsights({ memory }) {
  if (!memory) return null;

  const hasInsights = memory.insights && memory.insights.length > 0;

  return (
    <section className={styles.panel} aria-label="Memory Insights">
      <h2 className={styles.panelTitle}>Memory Insights</h2>
      <p className={styles.memorySubtext}>
        Patterns Vela has learned about your shop over time
      </p>

      {!hasInsights || memory.totalBriefs < 2 ? (
        <p className={styles.memoryEmpty}>
          Generate a few briefs to start building Vela's memory of your shop. Insights compound over time.
        </p>
      ) : (
        <>
          <p className={styles.memoryCount}>
            {memory.totalBriefs} brief{memory.totalBriefs !== 1 ? 's' : ''} in memory
          </p>
          <div className={styles.memoryTimeline}>
            {memory.insights.map(item => (
              <div key={item.id} className={styles.memoryEntry}>
                <span className={styles.memoryDate}>
                  {new Date(item.date).toLocaleDateString()}
                </span>
                <p className={styles.memoryText}>{item.keyInsights}</p>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

export default Tracking;
