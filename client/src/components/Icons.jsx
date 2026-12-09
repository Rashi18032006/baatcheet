// Small inline SVG icons (no icon library needed).
const Svg = ({ children, size = 20, ...props }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
    {children}
  </svg>
);

export const IconSend = (p) => <Svg {...p}><path d="M4 12l16-8-6 16-2.5-6.5L4 12z" /></Svg>;
export const IconAttach = (p) => <Svg {...p}><path d="M20 11.5l-8 8a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.4 8.4a1.7 1.7 0 0 1-2.4-2.4l7.6-7.6" /></Svg>;
export const IconReply = (p) => <Svg {...p}><path d="M9 7L4 12l5 5" /><path d="M4 12h10a6 6 0 0 1 6 6v1" /></Svg>;
export const IconEdit = (p) => <Svg {...p}><path d="M4 20h4L19 9l-4-4L4 16v4z" /><path d="M13.5 6.5l4 4" /></Svg>;
export const IconTrash = (p) => <Svg {...p}><path d="M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></Svg>;
export const IconClose = (p) => <Svg {...p}><path d="M6 6l12 12M18 6L6 18" /></Svg>;
export const IconBack = (p) => <Svg {...p}><path d="M15 5l-7 7 7 7" /></Svg>;
export const IconSearch = (p) => <Svg {...p}><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2" /></Svg>;
export const IconGroup = (p) => <Svg {...p}><circle cx="9" cy="8" r="3.2" /><path d="M3 19c.6-3.3 3-5 6-5s5.4 1.7 6 5" /><circle cx="17" cy="9" r="2.5" /><path d="M17 14c2.3.2 3.7 1.6 4 4" /></Svg>;
export const IconBell = (p) => <Svg {...p}><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15L6 16z" /><path d="M10 20a2 2 0 0 0 4 0" /></Svg>;
export const IconLogout = (p) => <Svg {...p}><path d="M14 4h5v16h-5" /><path d="M10 8l-4 4 4 4M6 12h10" /></Svg>;
export const IconFile = (p) => <Svg {...p}><path d="M7 3h7l5 5v13H7z" /><path d="M14 3v5h5" /></Svg>;
export const IconDown = (p) => <Svg {...p}><path d="M6 9l6 6 6-6" /></Svg>;
export const IconInfo = (p) => <Svg {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5M12 8h.01" /></Svg>;
export const IconRetry = (p) => <Svg {...p}><path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.5" /><path d="M4 4v4.5h4.5" /></Svg>;

// Message status ticks.
export function Ticks({ status, size = 16 }) {
  if (status === 'sending') {
    return (
      <svg className="ticks ticks--sending" width={size} height={size} viewBox="0 0 16 16" aria-label="Sending">
        <circle cx="8" cy="8" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <path d="M8 5v3.2l2 1.3" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }
  if (status === 'failed') {
    return (
      <svg className="ticks ticks--failed" width={size} height={size} viewBox="0 0 16 16" aria-label="Not sent">
        <circle cx="8" cy="8" r="6.5" fill="currentColor" />
        <path d="M8 4.5v4.2M8 11h.01" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  const double = status === 'delivered' || status === 'read';
  const label = { sent: 'Sent', delivered: 'Delivered', read: 'Read' }[status] || 'Sent';
  return (
    <svg className={`ticks ticks--${status}`} width={size + 4} height={size} viewBox="0 0 20 16" aria-label={label}>
      <path d="M1.5 8.5l3.5 3.5L12 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      {double && <path d="M7.5 11.5l.5.5L15 4.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}
