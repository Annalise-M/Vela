import { useState } from 'react';
import { API, apiFetch } from '../../api';
import styles from './Onboarding.module.css';

const STEPS = [
  { key: 'welcome', title: 'Welcome to Vela', subtitle: 'Your AI-powered Etsy shop intelligence agent' },
  { key: 'connect', title: 'Connect your shop', subtitle: 'Vela needs read access to generate your daily brief' },
  { key: 'context', title: 'Tell Vela about your shop', subtitle: 'This helps generate more relevant insights' },
  { key: 'ready', title: "You're all set!", subtitle: 'Head to the Dashboard to generate your first brief' },
];

const NICHE_OPTIONS = ['PCOS', 'Health & Wellness', 'Professional Services', 'Digital Products', 'Other'];

export default function Onboarding({ onComplete }) {
  const [step, setStep] = useState(0);
  const [form, setForm] = useState({ shopName: '', launchDate: '', niche: 'PCOS' });
  const [saving, setSaving] = useState(false);

  function next() {
    setStep(s => Math.min(s + 1, STEPS.length - 1));
  }

  function back() {
    setStep(s => Math.max(s - 1, 0));
  }

  async function saveAndNext() {
    setSaving(true);
    try {
      await apiFetch(`${API}/settings/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      next();
    } catch {
      // continue anyway
      next();
    } finally {
      setSaving(false);
    }
  }

  function finish() {
    localStorage.setItem('vela-onboarded', 'true');
    onComplete();
  }

  const current = STEPS[step];

  return (
    <div className={styles.overlay} onClick={finish}>
      <div className={styles.card} onClick={e => e.stopPropagation()}>
        <button className={styles.closeBtn} onClick={finish} aria-label="Close onboarding">&times;</button>
        {/* Progress dots */}
        <div className={styles.dots} aria-label={`Step ${step + 1} of ${STEPS.length}`}>
          {STEPS.map((_, i) => (
            <span key={i} className={`${styles.dot} ${i <= step ? styles.dotActive : ''}`} />
          ))}
        </div>

        <h1 className={styles.title}>{current.title}</h1>
        <p className={styles.subtitle}>{current.subtitle}</p>

        {/* Step content */}
        {step === 0 && (
          <div className={styles.stepContent}>
            <p className={styles.desc}>
              Vela analyzes your Etsy shop data and screenshots to deliver daily briefs with actionable insights, trend tracking, and AI-powered recommendations.
            </p>
            <button className={styles.primaryBtn} onClick={next}>Get Started</button>
          </div>
        )}

        {step === 1 && (
          <div className={styles.stepContent}>
            <a href={`${API}/auth/etsy/start`} className={styles.primaryBtn}>
              Connect with Etsy
            </a>
            <button className={styles.skipBtn} onClick={next}>Skip for now</button>
          </div>
        )}

        {step === 2 && (
          <div className={styles.stepContent}>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="ob-name">Shop name</label>
              <input
                id="ob-name"
                className={styles.input}
                value={form.shopName}
                onChange={e => setForm(f => ({ ...f, shopName: e.target.value }))}
                placeholder="Your Etsy shop name"
              />
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="ob-launch">Launch date</label>
              <input
                id="ob-launch"
                className={styles.input}
                type="date"
                value={form.launchDate}
                onChange={e => setForm(f => ({ ...f, launchDate: e.target.value }))}
              />
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="ob-niche">Niche</label>
              <select
                id="ob-niche"
                className={styles.input}
                value={form.niche}
                onChange={e => setForm(f => ({ ...f, niche: e.target.value }))}
              >
                {NICHE_OPTIONS.map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
            <div className={styles.btnRow}>
              <button className={styles.backBtn} onClick={back}>Back</button>
              <button className={styles.primaryBtn} onClick={saveAndNext} disabled={saving}>
                {saving ? 'Saving...' : 'Continue'}
              </button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className={styles.stepContent}>
            <p className={styles.desc}>
              Go to the Dashboard, upload a screenshot of your Etsy stats, and generate your first AI brief.
            </p>
            <button className={styles.primaryBtn} onClick={finish}>Go to Dashboard</button>
          </div>
        )}
      </div>
    </div>
  );
}
