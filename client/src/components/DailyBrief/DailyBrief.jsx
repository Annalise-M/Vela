import styles from './DailyBrief.module.css';

function markdownToHtml(md) {
  return md
    // headings
    .replace(/^### \d+\.\s*(.+)$/gm, '<h3>$1</h3>')
    .replace(/^### (.+)$/gm, '<h3>$1</h3>')
    .replace(/^## (.+)$/gm, '<h2>$1</h2>')
    // bold
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    // italic
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    // priority tags
    .replace(/\[HIGH\]/g, '<span class="priority-high">[HIGH]</span>')
    .replace(/\[MEDIUM\]/g, '<span class="priority-med">[MEDIUM]</span>')
    .replace(/\[LOW\]/g, '<span class="priority-low">[LOW]</span>')
    // unordered list items
    .replace(/^- (.+)$/gm, '<li>$1</li>')
    // wrap consecutive <li> in <ul>
    .replace(/((?:<li>.*<\/li>\n?)+)/g, '<ul>$1</ul>')
    // paragraphs (lines not already tagged)
    .replace(/^(?!<[hul]|<li)(.+)$/gm, '<p>$1</p>')
    // clean up empty paragraphs
    .replace(/<p>\s*<\/p>/g, '');
}

function DailyBrief({ brief, onClose }) {
  return (
    <section className={styles.brief}>
      <header className={styles.header}>
        <div>
          <h2 className={styles.title}>Daily Brief</h2>
          <p className={styles.date}>
            {new Date(brief.date).toLocaleDateString('en-US', {
              weekday: 'long', year: 'numeric', month: 'long', day: 'numeric',
            })}
          </p>
        </div>
        <div className={styles.sources}>
          {brief.dataSources.etsyApi && <span className={styles.sourceTag}>Etsy API</span>}
          {brief.dataSources.screenshot && <span className={styles.sourceTag}>Screenshot</span>}
          {brief.dataSources.previousBriefs > 0 && (
            <span className={styles.sourceTag}>{brief.dataSources.previousBriefs} prior briefs</span>
          )}
        </div>
      </header>
      <div
        className={styles.content}
        dangerouslySetInnerHTML={{ __html: markdownToHtml(brief.markdown) }}
      />
      {onClose && (
        <button className={styles.closeBtn} onClick={onClose}>Dismiss</button>
      )}
    </section>
  );
}

export default DailyBrief;
