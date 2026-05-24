import { useMemo, useState, useEffect, useCallback, useRef } from 'react';
import { API, apiFetch } from '../../api';
import { toActionKey, stripBold, parseBrief, parseActions } from '../../utils/briefParsing';
import styles from './BriefCard.module.css';

const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function writeCache(cacheKey, briefId, keysSet) {
  localStorage.setItem(cacheKey, JSON.stringify({
    briefId,
    keys: [...keysSet],
    cachedAt: new Date().toISOString(),
  }));
}

// Convert markdown bold to HTML strong tags
function boldToHtml(text) {
  return text.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
}

// Extract key numbers from bullet list text
function parseKeyNumbers(text) {
  if (!text) return [];
  const lines = text.split('\n').filter(l => l.trim().startsWith('-') || l.trim().startsWith('*'));
  return lines.map(line => {
    // Strip bold BEFORE stripping bullet markers (so ** pairs are intact)
    const clean = stripBold(line).replace(/^[\s\-]+/, '').trim();
    // Try to split on colon or em dash
    const separatorMatch = clean.match(/^(.+?)[:\u2014\u2013]\s*(.+)$/);
    if (separatorMatch) {
      return { label: separatorMatch[1].trim(), value: separatorMatch[2].trim() };
    }
    return { label: clean, value: '' };
  }).filter(n => n.label);
}

// Parse bullet items from a section body
function parseBullets(text) {
  if (!text) return [];

  // Try splitting on numbered items (1. 2. 3.) or bullet markers
  // First, split into paragraphs by double newline or numbered markers
  const numberedPattern = /(?:^|\n)(\d+)\.\s+/;
  const hasNumbered = numberedPattern.test(text);

  if (hasNumbered) {
    // Split on "1. ", "2. ", etc. and collect paragraphs
    const parts = text.split(/(?:^|\n)\d+\.\s+/).filter(Boolean);
    return parts.map(p => {
      const clean = boldToHtml(p.trim()).replace(/\n/g, ' ');
      return clean;
    }).filter(Boolean);
  }

  // Fallback: bullet-based parsing
  const collapsed = text.replace(/\*\*(\d+\.\s*.+?)\*\*\n([^*\-\n])/g, '- $1 $2');
  const bulletItems = collapsed.split('\n')
    .filter(l => l.trim().startsWith('-') || l.trim().match(/^\*[^*]/))
    .map(l => {
      let clean = boldToHtml(l).replace(/^[\s\-]+/, '').trim();
      return clean;
    })
    .filter(Boolean);

  if (bulletItems.length > 0) return bulletItems;

  // Final fallback: split on double newlines (bold paragraph style)
  return text.split(/\n\n+/)
    .map(p => p.trim())
    .filter(p => p.length > 0)
    .map(p => boldToHtml(p).replace(/\n/g, ' '));
}

// Detect positive/warning tint for number cards
function numberTint(value) {
  const v = value.toLowerCase();
  if (v.includes('up') || v.includes('increase') || v.includes('+') || v.includes('improved')) return 'positive';
  if (v.includes('down') || v.includes('decrease') || v.includes('drop') || v.includes('warning') || v.includes('0%')) return 'warning';
  return '';
}

function BriefCard({ brief, onDismiss }) {
  const [dismissed, setDismissed] = useState(false);
  const { headline, sections } = useMemo(() => parseBrief(brief.markdown), [brief.markdown]);

  const keyNumbersSection = sections.find(s => s.title.includes('KEY NUMBERS'));
  const actionsSection = sections.find(s => s.title.includes('ACTION'));
  const workingSection = sections.find(s => s.title.includes('WORKING'));
  const attentionSection = sections.find(s => s.title.includes('ATTENTION'));
  const patternsSection = sections.find(s => s.title.includes('PATTERN') || s.title.includes('MEMORY'));

  const keyNumbers = keyNumbersSection ? parseKeyNumbers(keyNumbersSection.body) : [];
  const actions = actionsSection ? parseActions(actionsSection.body) : [];
  const working = workingSection ? parseBullets(workingSection.body) : [];
  const attention = attentionSection ? parseBullets(attentionSection.body) : [];
  const patterns = patternsSection ? parseBullets(patternsSection.body) : [];

  // Build action keys for each action item
  const actionKeys = useMemo(() => actions.map(a => toActionKey(a.text)), [actions]);

  const briefId = brief.id || brief.date;
  const cacheKey = `vela-actions-${briefId}`;

  // Initialize from localStorage cache (fast, avoids flicker)
  const [checkedKeys, setCheckedKeys] = useState(() => {
    try {
      const cached = JSON.parse(localStorage.getItem(cacheKey) || '{}');
      if (cached.briefId === briefId && cached.cachedAt) {
        const age = Date.now() - new Date(cached.cachedAt).getTime();
        if (age < CACHE_TTL_MS) return new Set(cached.keys || []);
      }
    } catch {}
    return new Set();
  });
  const hydratedRef = useRef(false);

  // Hydrate from DB on mount — DB is authoritative
  useEffect(() => {
    if (hydratedRef.current) return;
    hydratedRef.current = true;

    apiFetch(`${API}/brief/state?briefId=${encodeURIComponent(briefId)}`)
      .then(r => r.json())
      .then(data => {
        if (data.completedActions?.length > 0) {
          setCheckedKeys(prev => {
            const merged = new Set([...prev, ...data.completedActions]);
            writeCache(cacheKey, briefId, merged);
            return merged;
          });
        }
      })
      .catch(() => {}); // Non-fatal — localStorage cache remains
  }, [briefId, cacheKey]);

  function toggleAction(index) {
    const key = actionKeys[index];
    if (!key) return;

    setCheckedKeys(prev => {
      const next = new Set(prev);
      const completed = !next.has(key);
      if (completed) next.add(key);
      else next.delete(key);
      writeCache(cacheKey, briefId, next);

      // Persist to DB
      apiFetch(`${API}/brief/state`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          briefId,
          actionKey: key,
          actionText: actions[index]?.text,
          completed,
        }),
      }).catch(() => {}); // Non-fatal

      return next;
    });
  }

  // Sync when AskVela marks actions complete via event
  const handleActionsUpdated = useCallback((e) => {
    if (e.detail?.briefId === briefId && e.detail?.keys?.length > 0) {
      setCheckedKeys(prev => {
        const merged = new Set([...prev, ...e.detail.keys]);
        writeCache(cacheKey, briefId, merged);
        return merged;
      });
    }
  }, [briefId, cacheKey]);

  useEffect(() => {
    window.addEventListener('vela-actions-updated', handleActionsUpdated);
    return () => window.removeEventListener('vela-actions-updated', handleActionsUpdated);
  }, [handleActionsUpdated]);

  // Derive checked indices from keys for rendering
  const checkedActions = actionKeys
    .map((k, i) => checkedKeys.has(k) ? i : -1)
    .filter(i => i >= 0);

  const handleDismiss = async () => {
    const dismissUrl = `${API}/brief/${brief.id}/dismiss`;
    setDismissed(true);
    if (onDismiss) onDismiss();
    try {
      const res = await apiFetch(dismissUrl, { method: 'POST' });
      if (!res.ok) throw new Error(`Dismiss failed: ${res.status}`);
    } catch (err) {
      setDismissed(false);
      console.error('Dismiss error:', err);
    }
  };

  const dateStr = new Date(brief.date).toLocaleDateString('en-US', {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
  });

  if (dismissed) return null;

  return (
    <article className={styles.card} aria-label={`Brief for ${dateStr}`}>
      {onDismiss && (
        <button className={styles.dismissX} onClick={handleDismiss} title="Dismiss brief" aria-label="Dismiss brief">
          &#x2715;
        </button>
      )}
      {/* Metadata bar */}
      <div className={styles.meta}>
        <span className={styles.metaDate}>{dateStr}</span>
        <div className={styles.metaRight}>
          <div className={styles.metaBadges}>
            {brief.dataSources?.screenshot && (
              <span className={`${styles.badge} ${styles.badgeSource}`}>Screenshot</span>
            )}
            {brief.dataSources?.etsyApi && (
              <span className={`${styles.badge} ${styles.badgeSource}`}>API</span>
            )}
            {brief.stage && (
              <span className={`${styles.badge} ${styles.badgeStage}`}>{brief.stage.replace(/-/g, ' ')}</span>
            )}
          </div>
        </div>
      </div>

      {/* Headline */}
      {headline && <h2 className={styles.headline}>{headline}</h2>}

      <BriefChat markdown={brief.markdown} actions={actions} briefId={briefId} actionKeys={actionKeys} />

      {/* Today's Actions — up top for immediate visibility */}
      {actions.length > 0 && (
        <div className={styles.actionsPanel}>
          <h3 className={styles.sectionHeader}>Today's Actions</h3>
          <ul className={styles.actionList}>
            {actions.map((action, i) => {
              const done = checkedActions.includes(i);
              return (
                <li key={i} className={`${styles.actionItem} ${done ? styles.actionDone : ''}`}>
                  {action.priority && (
                    <span className={`${styles.priorityBadge} ${
                      action.priority === 'HIGH' ? styles.priorityHigh :
                      action.priority === 'MEDIUM' ? styles.priorityMedium :
                      styles.priorityLow
                    }`}>
                      {action.priority}
                    </span>
                  )}
                  <span className={styles.actionText}>{action.text}</span>
                  <button
                    className={`${styles.actionCheck} ${done ? styles.actionChecked : ''}`}
                    onClick={() => toggleAction(i)}
                    aria-label={done ? 'Mark as incomplete' : 'Mark as complete'}
                  />
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Key Numbers */}
      {keyNumbers.length > 0 && (() => {
        const compact = keyNumbers.filter(n => (n.value || '').length <= 50);
        const detailed = keyNumbers.filter(n => (n.value || '').length > 50);
        return (
          <>
            {compact.length > 0 && (
              <div className={styles.numbersGrid}>
                {compact.map((n, i) => (
                  <div key={i} className={`${styles.numberCard} ${n.value ? styles[numberTint(n.value)] : ''}`}>
                    <span className={styles.numberValue}>{n.value || '—'}</span>
                    <span className={styles.numberLabel}>{n.label}</span>
                  </div>
                ))}
              </div>
            )}
            {detailed.length > 0 && (
              <div className={styles.detailedNumbers}>
                {detailed.map((n, i) => (
                  <div key={i} className={styles.detailedRow}>
                    <span className={styles.detailedLabel}>{n.label}</span>
                    <span className={styles.detailedValue}>{n.value}</span>
                  </div>
                ))}
              </div>
            )}
          </>
        );
      })()}

      {/* What's Working + What Needs Attention — side by side on wide screens */}
      {(working.length > 0 || attention.length > 0) && (
        <div className={styles.twoCol}>
          {working.length > 0 && (
            <div className={styles.section}>
              <h3 className={`${styles.sectionHeader} ${styles.sage}`}>What's Working</h3>
              <ul className={styles.bulletList}>
                {working.map((item, i) => (
                  <li key={i} className={styles.bulletItem} dangerouslySetInnerHTML={{ __html: item }} />
                ))}
              </ul>
            </div>
          )}
          {attention.length > 0 && (
            <div className={styles.section}>
              <h3 className={styles.sectionHeader}>What Needs Attention</h3>
              <ul className={styles.bulletList}>
                {attention.map((item, i) => (
                  <li key={i} className={styles.bulletItem} dangerouslySetInnerHTML={{ __html: item }} />
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Patterns & Memory */}
      {patterns.length > 0 && (
        <div className={styles.section}>
          <h3 className={`${styles.sectionHeader} ${styles.sage}`}>Patterns & Memory</h3>
          <ul className={styles.bulletList}>
            {patterns.map((item, i) => (
              <li key={i} className={styles.bulletItem} dangerouslySetInnerHTML={{ __html: item }} />
            ))}
          </ul>
        </div>
      )}

      <BriefExport brief={brief} dateStr={dateStr} />

    </article>
  );
}

function BriefExport({ brief, dateStr }) {
  const [copied, setCopied] = useState(false);

  function getPlainText() {
    const header = `Vela Daily Brief — ${dateStr}\n${'='.repeat(40)}\n\n`;
    const body = (brief.markdown || '')
      .replace(/###?\s*\d+\.\s*/g, '\n')
      .replace(/\*\*/g, '')
      .replace(/^- /gm, '  - ');
    return header + body.trim();
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(getPlainText());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // fallback
    }
  }

  function handleDownload() {
    const text = getPlainText();
    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vela-brief-${new Date(brief.date).toISOString().split('T')[0]}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className={styles.exportBar}>
      <button className={styles.exportBtn} onClick={handleCopy}>
        {copied ? 'Copied!' : 'Copy brief'}
      </button>
      <button className={styles.exportBtn} onClick={handleDownload}>
        Download .txt
      </button>
    </div>
  );
}

function BriefChat({ markdown, actions, briefId, actionKeys }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);

  const actionTexts = useMemo(() => (actions || []).map(a => a.text), [actions]);

  async function handleSend(e) {
    e.preventDefault();
    const q = input.trim();
    if (!q || loading) return;

    const userMsg = { role: 'user', content: q };
    const updated = [...messages, userMsg];
    setMessages(updated);
    setInput('');
    setLoading(true);

    try {
      const body = {
        briefMarkdown: markdown,
        question: q,
        history: messages,
        briefId,
        mode: 'brief',
      };
      if (actionTexts.length > 0) {
        body.actions = actionTexts;
      }

      const res = await apiFetch(`${API}/brief/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      setMessages(prev => [...prev, {
        role: 'assistant',
        content: data.answer || data.error,
        memoryUpdated: data.memoryUpdated || false,
      }]);

      // If server matched completed actions, notify BriefCard via event with keys
      if (data.completedActionKeys?.length > 0 && briefId) {
        window.dispatchEvent(new CustomEvent('vela-actions-updated', {
          detail: { briefId, keys: data.completedActionKeys },
        }));
      }
    } catch {
      setMessages(prev => [...prev, { role: 'assistant', content: 'Something went wrong. Try again.' }]);
    } finally {
      setLoading(false);
    }
  }

  if (!open) {
    return (
      <div className={styles.chatToggle}>
        <button className={styles.chatToggleBtn} onClick={() => setOpen(true)}>
          Ask about this brief
        </button>
      </div>
    );
  }

  return (
    <div className={styles.chatSection}>
      <div className={styles.chatHeader}>
        <span className={styles.chatTitle}>Ask About This Brief</span>
        <button className={styles.chatCloseBtn} onClick={() => setOpen(false)} aria-label="Close chat">&times;</button>
      </div>
      {messages.length > 0 && (
        <div className={styles.chatMessages}>
          {messages.map((m, i) => (
            <div key={i} className={`${styles.chatMsg} ${m.role === 'user' ? styles.chatUser : styles.chatAssistant}`}>
              {m.content}
              {m.memoryUpdated && <span className={styles.memoryNote}>Noted in shop memory</span>}
            </div>
          ))}
          {loading && <div className={`${styles.chatMsg} ${styles.chatAssistant}`}>Thinking...</div>}
        </div>
      )}
      <form className={styles.chatForm} onSubmit={handleSend}>
        <input
          className={styles.chatInput}
          value={input}
          onChange={e => setInput(e.target.value)}
          placeholder="Why is my CTR low?"
          disabled={loading}
          aria-label="Ask a question about this brief"
        />
        <button className={styles.chatSendBtn} type="submit" disabled={loading || !input.trim()}>
          Send
        </button>
      </form>
    </div>
  );
}

export default BriefCard;
