import { useState, useRef, useEffect, useMemo } from 'react';
import { API, apiFetch } from '../../api';
import { extractActions } from '../../utils/briefParsing';
import styles from './AskVela.module.css';

const MAX_IMAGES = 12;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const base64 = reader.result.split(',')[1];
      resolve({ data: base64, mediaType: file.type });
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function AskVela({ brief }) {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [latestBrief, setLatestBrief] = useState(null);
  const [attachments, setAttachments] = useState([]);
  const messagesRef = useRef(null);
  const inputRef = useRef(null);
  const fileInputRef = useRef(null);

  // Use prop brief if available, otherwise fetch latest on mount
  const activeBrief = brief || latestBrief;

  useEffect(() => {
    if (brief) return;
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

  function handleFiles(e) {
    const files = Array.from(e.target.files || []);
    const valid = files.filter(f => ALLOWED_TYPES.includes(f.type));
    const remaining = MAX_IMAGES - attachments.length;
    const toAdd = valid.slice(0, remaining).map(f => ({
      file: f,
      preview: URL.createObjectURL(f),
      name: f.name,
    }));
    setAttachments(prev => [...prev, ...toAdd]);
    e.target.value = '';
  }

  function removeAttachment(index) {
    setAttachments(prev => {
      URL.revokeObjectURL(prev[index].preview);
      return prev.filter((_, i) => i !== index);
    });
  }

  async function handleSend(e) {
    e.preventDefault();
    const q = input.trim();
    if ((!q && attachments.length === 0) || loading) return;

    if (!expanded) setExpanded(true);

    const hasImages = attachments.length > 0;
    const userMsg = {
      role: 'user',
      content: q || (hasImages ? `[${attachments.length} image${attachments.length > 1 ? 's' : ''} attached]` : ''),
      imageCount: hasImages ? attachments.length : 0,
    };
    setMessages(prev => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    // Convert attachments to base64 before clearing
    let images = [];
    if (hasImages) {
      try {
        images = await Promise.all(attachments.map(a => fileToBase64(a.file)));
      } catch {
        images = [];
      }
    }
    // Clean up previews
    attachments.forEach(a => URL.revokeObjectURL(a.preview));
    setAttachments([]);

    try {
      const briefId = activeBrief?.id || activeBrief?.date || null;
      const body = {
        question: q || '[Images attached for analysis]',
        history: messages.map(m => ({ role: m.role, content: m.content })),
        mode: 'general',
      };
      if (briefId) body.briefId = briefId;
      if (actionTexts.length > 0) body.actions = actionTexts;
      if (images.length > 0) body.images = images;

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
    attachments.forEach(a => URL.revokeObjectURL(a.preview));
    setAttachments([]);
  }

  const canSend = (input.trim() || attachments.length > 0) && !loading;

  return (
    <section className={styles.askVela} aria-label="Ask Vela">
      <form className={styles.inputRow} onSubmit={handleSend}>
        <label className={styles.label} htmlFor="ask-vela-input">Ask Vela</label>

        {attachments.length > 0 && (
          <div className={styles.thumbnails}>
            {attachments.map((a, i) => (
              <div key={i} className={styles.thumb}>
                <img src={a.preview} alt={a.name} className={styles.thumbImg} />
                <button type="button" className={styles.thumbRemove} onClick={() => removeAttachment(i)} aria-label={`Remove ${a.name}`}>&times;</button>
              </div>
            ))}
            <p className={styles.imageNote}>Images shared here will be noted in shop memory</p>
          </div>
        )}

        <div className={styles.inputWrap}>
          <button
            type="button"
            className={styles.attachBtn}
            onClick={() => fileInputRef.current?.click()}
            disabled={loading || attachments.length >= MAX_IMAGES}
            aria-label="Attach images"
            title={attachments.length >= MAX_IMAGES ? `Max ${MAX_IMAGES} images` : 'Attach images'}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 8.5V11a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3h2.5" />
              <rect x="9" y="2" width="5" height="5" rx="1" />
            </svg>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept={ALLOWED_TYPES.join(',')}
            multiple
            onChange={handleFiles}
            className={styles.fileInput}
            aria-hidden="true"
            tabIndex={-1}
          />
          <input
            ref={inputRef}
            id="ask-vela-input"
            className={styles.input}
            value={input}
            onChange={e => setInput(e.target.value)}
            placeholder="What should I focus on today?"
            disabled={loading}
          />
          <button className={styles.sendBtn} type="submit" disabled={!canSend}>
            {loading ? 'Thinking...' : 'Ask'}
          </button>
        </div>
        <p className={styles.helperText}>
          Confirmations update action state automatically. New context is saved to shop memory for the next brief.
        </p>
      </form>

      {expanded && messages.length > 0 && (
        <div className={styles.chat}>
          <div className={styles.chatMessages} ref={messagesRef}>
            {messages.map((m, i) => (
              <div key={i} className={`${styles.chatMsg} ${m.role === 'user' ? styles.chatUser : styles.chatAssistant}`}>
                {m.imageCount > 0 && (
                  <span className={styles.imageTag}>{m.imageCount} image{m.imageCount > 1 ? 's' : ''}</span>
                )}
                {m.content}
                {m.memoryUpdated && <span className={styles.memoryNote}>Noted in shop memory</span>}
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
