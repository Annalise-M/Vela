// Shared brief parsing utilities
// Used by BriefCard and AskVela to ensure identical action text derivation

function stripBold(text) {
  return text.replace(/\*\*(.+?)\*\*/g, '$1');
}

// Generate a stable key from action text — must match server's actionKey()
function toActionKey(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 80);
}

// Parse brief markdown into structured sections
function parseBrief(markdown) {
  if (!markdown) return { headline: '', sections: [] };

  const sectionPattern = /^###?\s*\d+\.\s*(.+)$/gm;
  const parts = [];
  let lastIndex = 0;
  let match;

  while ((match = sectionPattern.exec(markdown)) !== null) {
    if (lastIndex > 0) {
      parts[parts.length - 1].body = markdown.slice(lastIndex, match.index).trim();
    }
    parts.push({ title: match[1].trim().toUpperCase(), body: '' });
    lastIndex = match.index + match[0].length;
  }

  if (parts.length > 0) {
    parts[parts.length - 1].body = markdown.slice(lastIndex).trim();
  }

  const rawHeadline = parts.find(p => p.title.includes('HEADLINE'))?.body?.split('\n')[0] || '';
  const headline = stripBold(rawHeadline).replace(/^[#>\s]+/, '').trim();

  return { headline, sections: parts };
}

// Parse action items with priority tags from section body text
function parseActions(text) {
  if (!text) return [];
  const lines = text.split('\n').filter(l => {
    const t = l.trim();
    return t.startsWith('-') || t.startsWith('*') || /^\d+\./.test(t) || /^\[?(HIGH|MEDIUM|LOW)\]?/i.test(t);
  });
  return lines.map(line => {
    const clean = stripBold(line).replace(/^[\s\-\d.]+/, '').trim();
    let priority = null;
    let actionText = clean;

    const priorityMatch = clean.match(/^\[?(HIGH|MEDIUM|LOW)\]?\s*[:\-—]?\s*/i);
    if (priorityMatch) {
      priority = priorityMatch[1].toUpperCase();
      actionText = clean.slice(priorityMatch[0].length).trim();
    }

    if (!priority && actionText.length > 120) return null;

    return { priority, text: actionText };
  }).filter(a => a && a.text);
}

// Extract action items from full brief markdown
function extractActions(markdown) {
  const { sections } = parseBrief(markdown);
  const actionsSection = sections.find(s => s.title.includes('ACTION'));
  return actionsSection ? parseActions(actionsSection.body) : [];
}

export { stripBold, toActionKey, parseBrief, parseActions, extractActions };
