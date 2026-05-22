import { useState, useRef, useEffect, useMemo } from 'react';
import { API, apiFetch } from '../../api';
import { extractActions } from '../../utils/briefParsing';
import styles from './AskVela.module.css';

function AskVela({ brief }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const messagesRef = useRef(null);
  const inputRef = useRef(null);

  const actions = useMemo(() => extractActions(brief?.markdown).map(a => a.text), [brief?.markdown]);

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
      const briefId = brief?.id || brief?.date;
      const body = {
        question: q,
        history: messages,
      };
      if (briefId) body.briefId = briefId;
      if (actions.length > 0) body.actions = actions;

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
