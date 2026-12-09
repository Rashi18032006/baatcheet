// Shows message text with clickable links. We never use dangerouslySetInnerHTML,
// so a message can't inject HTML or scripts into the page.
const URL_RE = /(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g;

export function RichText({ text }) {
  if (!text) return null;
  return text.split(URL_RE).map((part, i) =>
    i % 2 === 1
      ? <a key={i} href={part} target="_blank" rel="noopener noreferrer">{part}</a>
      : <span key={i}>{part}</span>);
}

// Search results come back with matches wrapped in [[ ]]; turn those into <mark>.
export function Highlighted({ text }) {
  return (text || '').split(/(\[\[.*?\]\])/g).map((part, i) =>
    part.startsWith('[[') && part.endsWith(']]')
      ? <mark key={i}>{part.slice(2, -2)}</mark>
      : <span key={i}>{part}</span>);
}
