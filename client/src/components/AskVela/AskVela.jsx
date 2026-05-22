import { useState, useRef, useEffect, useMemo } from 'react';
import { API, apiFetch } from '../../api';
import { extractActions } from '../../utils/briefParsing';
import styles from './AskVela.module.css';

function AskVela({ brief }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [latestBrief, setLatestBrief] = useState(null);
  const messagesRef = useRef(null);
  const inputRef = useRef(null);

  // Use prop brief if available, otherwise fetch latest on mount
  const activeBrief = brief || latestBrief;

  useEffect(() => {
    if (brief) return; // prop brief takes priority
    apiFetch(`${API}/brief/history`).then(r => r.json()).then(briefs => {
      if (briefs.length > 0) setLatestBrief(briefs[0]);
    }).catch(() => {});
  }, [brief]);

  const actions = useMemo(() => extractActions(activeBrief?.markdown), [activeBrief?.markdown]);
  const actionTexts = useMemo(() => actions.map(a => a.text), [actions]);

  useEffect(() => {
    if (expanded && inputRef.current) {
      inputRef.current.focus();
    }
  }, [expanded]);

  useEffect(() => {
    if (messagesRef.current) {
      messagesRef.current.scrollTop = messagesRef.current.scrollHeight;
    }
  }, [messages]);

  async function handleSend(e) {
    e.preventDefault();
    const q = input.trim();
    if (!q || loading) return;

    if (!expanded) setExpanded(true);

    const userMsg = { role: 'user', content: q };
    const updated = [...messages, userMsg];
    setMessages(updated);
    setInput('');
    setLoading(true);

    try {
      const briefId = activeBrief?.id || activeBrief?.date || null;
      const body = {
        question: q,
        history: messages,
      };
      if (briefId) body.briefId = briefId;
      if (actionTexts.length > 0) body.actions = actionTexts;

      const res = await apiFetch(`${API}/brief/ask`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      setMessages(prev => [...prev, { role: 'assistant', content: data.answer || data.error }]);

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

  function handleClear() {
    setMessages([]);
    setExpanded(false);
  }

  return (
    <section className={styles.askVela} aria-label="Ask Vela">
      <form className={styles.inputRow} onSubmit={handleSend}>
        <label className={styles.label} htmlFor="ask-vela-input">Ask Vela</label>
        <div className={styles.inputWrap}>
          <input
            ref={inputRef}
            id="ask-vela-input"
            className={styles.input}
            value={input}
            onChange={e => setInput(e.target.value)}
            placeholder="What should I focus on today?"
            disabled={loading}
          />
          <button className={styles.sendBtn} type="submit" disabled={loading || !input.trim()}>
            {loading ? 'Thinking...' : 'Ask'}
          </button>
        </div>
      </form>

      {expanded && messages.length > 0 && (
        <div className={styles.chat}>
          <div className={styles.chatMessages} ref={messagesRef}>
            {messages.map((m, i) => (
              <div key={i} className={`${styles.chatMsg} ${m.role === 'user' ? styles.chatUser : styles.chatAssistant}`}>
                {m.content}
              </div>
            ))}
            {loading && <div className={`${styles.chatMsg} ${styles.chatAssistant}`}>Thinking...</div>}
          </div>
          <button className={styles.clearBtn} onClick={handleClear}>Clear conversation</button>
        </div>
      )}
    </section>
  );
}

export default AskVela;
