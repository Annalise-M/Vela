import { useState, useEffect } from 'react';
import { API, apiFetch } from '../api';
import styles from './Settings.module.css';

const NICHE_OPTIONS = ['PCOS', 'Health & Wellness', 'Professional Services', 'Digital Products', 'Other'];
const STAGE_OPTIONS = [
  { value: 'pre-first-sale', label: 'Pre-First-Sale' },
  { value: '1-10-sales', label: '1-10 Sales' },
  { value: '10-50-sales', label: '10-50 Sales' },
  { value: 'scaling', label: 'Scaling' },
];

function Settings() {
  const [form, setForm] = useState(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [tokenStats, setTokenStats] = useState(null);

  useEffect(() => {
    apiFetch(`${API}/settings`)
      .then(res => {
        if (!res.ok) throw new Error('Failed to load settings');
        return res.json();
      })
      .then(setForm)
      .catch(err => setError(err.message));

    apiFetch(`${API}/brief/debug/memory-stats`)
      .then(res => res.ok ? res.json() : null)
      .then(setTokenStats)
      .catch(() => {});
  }, []);

  function update(key, value) {
    setForm(f => ({ ...f, [key]: value }));
    setSaved(false);
  }

  async function handleSave() {
    setSaving(true);
    try {
      const res = await apiFetch(`${API}/settings/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      if (!res.ok) throw new Error('Save failed');
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  if (error) {
    return <div className={styles.page}><p className={styles.error} role="alert">{error}</p></div>;
  }

  if (!form) {
    return (
      <div className={styles.page} aria-busy="true">
        <p className="sr-only" role="status">Loading settings...</p>
        <div className={`${styles.skeleton} ${styles.skeletonWide}`} />
        <div className={styles.panel}>
          <div className={`${styles.skeleton} ${styles.skeletonMed}`} />
          <div className={`${styles.skeleton} ${styles.skeletonMed}`} />
        </div>
      </div>
    );
  }

  const daysSinceLaunch = form.launchDate
    ? Math.floor((Date.now() - new Date(form.launchDate).getTime()) / 86400000)
    : null;

  const daysSinceSEO = form.seoUpdateDate
    ? Math.floor((Date.now() - new Date(form.seoUpdateDate).getTime()) / 86400000)
    : null;

  return (
    <div className={styles.page}>
      <h1 className={styles.title}>Settings</h1>

      <div className={styles.panel}>
        <h2 className={styles.panelTitle}>Shop Context</h2>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="shop-name">Shop name</label>
          <input
            id="shop-name"
            className={styles.input}
            value={form.shopName}
            onChange={e => update('shopName', e.target.value)}
            placeholder="Your Etsy shop name"
          />
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="launch-date">Launch date</label>
          <input
            id="launch-date"
            className={styles.input}
            type="date"
            value={form.launchDate}
            onChange={e => update('launchDate', e.target.value)}
          />
          {daysSinceLaunch != null && (
            <p className={styles.hint}>Day {daysSinceLaunch} since launch</p>
          )}
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="niche">Niche</label>
          <select
            id="niche"
            className={styles.select}
            value={form.niche}
            onChange={e => update('niche', e.target.value)}
          >
            {NICHE_OPTIONS.map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="stage">Current stage</label>
          <select
            id="stage"
            className={styles.select}
            value={form.stage}
            onChange={e => update('stage', e.target.value)}
          >
            {STAGE_OPTIONS.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="seo-date">SEO update date</label>
          <input
            id="seo-date"
            className={styles.input}
            type="date"
            value={form.seoUpdateDate}
            onChange={e => update('seoUpdateDate', e.target.value)}
          />
          {daysSinceSEO != null && (
            <p className={styles.hint}>{daysSinceSEO} days ago</p>
          )}
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="active-listings">Active listings in your shop</label>
          <input
            id="active-listings"
            className={styles.input}
            type="number"
            min="0"
            value={form.activeListingCount || ''}
            onChange={e => update('activeListingCount', e.target.value)}
            placeholder="e.g. 12"
          />
          <p className={styles.hint}>Confirmed count prevents screenshot overcounting</p>
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="notes">Notes</label>
          <textarea
            id="notes"
            className={styles.textarea}
            rows={4}
            value={form.notes}
            onChange={e => update('notes', e.target.value)}
            placeholder="Anything the agent should know about your shop..."
          />
        </div>
      </div>

      <div className={styles.panel}>
        <h2 className={styles.panelTitle}>Goals</h2>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="sales-goal">Sales target</label>
          <input
            id="sales-goal"
            className={styles.input}
            type="number"
            min="0"
            value={form.salesGoal || ''}
            onChange={e => update('salesGoal', e.target.value)}
            placeholder="e.g. 10"
          />
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="goal-date">Target date</label>
          <input
            id="goal-date"
            className={styles.input}
            type="date"
            value={form.goalDate || ''}
            onChange={e => update('goalDate', e.target.value)}
          />
          {form.goalDate && (() => {
            const days = Math.ceil((new Date(form.goalDate) - Date.now()) / 86400000);
            return days > 0 ? (
              <p className={styles.hint}>{days} days remaining</p>
            ) : (
              <p className={styles.hint}>Target date has passed</p>
            );
          })()}
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="visits-goal">Monthly visits target</label>
          <input
            id="visits-goal"
            className={styles.input}
            type="number"
            min="0"
            value={form.visitsGoal || ''}
            onChange={e => update('visitsGoal', e.target.value)}
            placeholder="e.g. 500"
          />
        </div>
      </div>

      <div className={styles.panel}>
        <h2 className={styles.panelTitle}>Agent Preferences</h2>

        <fieldset className={styles.field}>
          <legend className={styles.label}>Brief tone</legend>
          <div className={styles.radioGroup}>
            <label className={styles.radioLabel}>
              <input type="radio" name="tone" value="direct" checked={form.briefTone === 'direct'} onChange={() => update('briefTone', 'direct')} />
              Direct
            </label>
            <p className={styles.radioDesc}>No fluff, just the call</p>
            <label className={styles.radioLabel}>
              <input type="radio" name="tone" value="encouraging" checked={form.briefTone === 'encouraging'} onChange={() => update('briefTone', 'encouraging')} />
              Encouraging
            </label>
            <p className={styles.radioDesc}>Warm + actionable</p>
            <label className={styles.radioLabel}>
              <input type="radio" name="tone" value="balanced" checked={form.briefTone === 'balanced'} onChange={() => update('briefTone', 'balanced')} />
              Balanced
            </label>
            <p className={styles.radioDesc}>Default — direct with context</p>
          </div>
        </fieldset>

        <fieldset className={styles.field}>
          <legend className={styles.label}>Priority focus</legend>
          <div className={styles.radioGroup}>
            <label className={styles.radioLabel}>
              <input type="radio" name="focus" value="traffic" checked={form.priorityFocus === 'traffic'} onChange={() => update('priorityFocus', 'traffic')} />
              Traffic
            </label>
            <p className={styles.radioDesc}>Getting found</p>
            <label className={styles.radioLabel}>
              <input type="radio" name="focus" value="conversion" checked={form.priorityFocus === 'conversion'} onChange={() => update('priorityFocus', 'conversion')} />
              Conversion
            </label>
            <p className={styles.radioDesc}>Turning clicks to sales</p>
            <label className={styles.radioLabel}>
              <input type="radio" name="focus" value="product" checked={form.priorityFocus === 'product'} onChange={() => update('priorityFocus', 'product')} />
              Product
            </label>
            <p className={styles.radioDesc}>What to build next</p>
            <label className={styles.radioLabel}>
              <input type="radio" name="focus" value="all" checked={form.priorityFocus === 'all'} onChange={() => update('priorityFocus', 'all')} />
              All
            </label>
            <p className={styles.radioDesc}>Balanced across everything</p>
          </div>
        </fieldset>
      </div>

      <div className={styles.panel}>
        <h2 className={styles.panelTitle}>Connection Status</h2>
        <div className={styles.statusRow}>
          <span className={styles.statusLabel}>Etsy API</span>
          <span className={`${styles.badge} ${form.etsyConnected ? styles.badgeConnected : styles.badgePending}`}>
            {form.etsyConnected ? 'Connected' : 'Pending approval'}
          </span>
        </div>
        <div className={styles.statusRow}>
          <span className={styles.statusLabel}>Anthropic API</span>
          <span className={`${styles.badge} ${form.anthropicConnected ? styles.badgeConnected : styles.badgePending}`}>
            {form.anthropicConnected ? 'Connected' : 'Not configured'}
          </span>
        </div>
      </div>

      {tokenStats && (
        <div className={styles.panel}>
          <h2 className={styles.panelTitle}>Token Usage (30 days)</h2>
          <div className={styles.statusRow}>
            <span className={styles.statusLabel}>Total cost</span>
            <span className={styles.statusLabel}>{tokenStats.total_cost_30d}</span>
          </div>
          <div className={styles.statusRow}>
            <span className={styles.statusLabel}>Briefs generated</span>
            <span className={styles.statusLabel}>{tokenStats.total_briefs}</span>
          </div>
          <div className={styles.statusRow}>
            <span className={styles.statusLabel}>Shop memory</span>
            <span className={styles.statusLabel}>{tokenStats.shop_memory_words} words ({tokenStats.shop_memory_estimated_tokens} tokens)</span>
          </div>
          {tokenStats.token_usage_30d?.length > 0 && (
            <table className={styles.usageTable}>
              <thead>
                <tr>
                  <th>Call type</th>
                  <th>Calls</th>
                  <th>Cost</th>
                </tr>
              </thead>
              <tbody>
                {tokenStats.token_usage_30d.map(row => (
                  <tr key={row.call_type}>
                    <td>{row.call_type}</td>
                    <td>{row.calls}</td>
                    <td>${parseFloat(row.total_cost).toFixed(4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {tokenStats.warning && (
            <p className={styles.hint} style={{ color: 'var(--color-coral)', marginTop: '0.75rem' }}>{tokenStats.warning}</p>
          )}
        </div>
      )}

      <div className={styles.panel}>
        <h2 className={styles.panelTitle}>Legal</h2>
        <p className={styles.legal}>
          The term "Etsy" is a trademark of Etsy, Inc. This application uses the Etsy API but is not endorsed or certified by Etsy, Inc.
        </p>
      </div>

      <button className={styles.saveBtn} onClick={handleSave} disabled={saving}>
        {saving ? 'Saving...' : 'Save Settings'}
      </button>
      {saved && <p className={styles.saveFeedback} role="status" aria-live="polite">Saved</p>}
    </div>
  );
}

export default Settings;
