import { useEffect, useRef } from 'react';
import { IconClose } from './Icons';

// Accessible dialog: Escape closes it, focus moves inside, clicking the backdrop closes it.
export default function Modal({ title, onClose, children }) {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // Runs once when the dialog opens (not on every re-render, or focus would jump around).
  useEffect(() => {
    const previous = document.activeElement;
    ref.current?.querySelector('input, button')?.focus();
    const onKey = (e) => { if (e.key === 'Escape') closeRef.current(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); previous?.focus?.(); };
  }, []);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <div className="airmail" aria-hidden="true" />
        <header className="modal__head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><IconClose /></button>
        </header>
        {children}
      </div>
    </div>
  );
}
