// Small shared pieces: icons, theme switch, dialogs, checkbox rows.
import React, { useEffect, useRef } from 'react';
import { useTheme } from '../context/ThemeContext';

const PATHS = {
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  moon: <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z" />,
  today: <><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M8 3v4M16 3v4M4 10h16" /></>,
  habits: <path d="M17 3l3 3-3 3M20 6H8a4 4 0 0 0-4 4v1M7 21l-3-3 3-3M4 18h12a4 4 0 0 0 4-4v-1" />,
  insights: <path d="M5 20V11M12 20V5M19 20v-6" />,
  foryou: <path d="M12 6c-2-1.5-5-2-8-1.5V19c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V4.5C17 4 14 4.5 12 6zv14" />,
  archive: <path d="M4 8h16v11H4zM3 4h18v4H3zM10 12h4" />,
  chat: <path d="M20 12a8 8 0 0 1-11.5 7.2L4 20l1-4A8 8 0 1 1 20 12z" />,
  focus: <><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="2.5" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  check: <path d="M5 12.5l4.5 4.5L19 7" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  trash: <path d="M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13" />,
  edit: <path d="M4 20h4L19 9l-4-4L4 16z" />,
  sunset: <path d="M4 18h16M7 18a5 5 0 0 1 10 0M12 5v5M9.5 7.5L12 10l2.5-2.5" />
};

export function Icon({ name }) {
  return <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">{PATHS[name]}</svg>;
}

export function ThemeButton() {
  const { theme, toggleTheme } = useTheme();
  const dark = theme === 'dark';
  return (
    <button type="button" className="tool" onClick={toggleTheme} aria-label={`Switch to ${dark ? 'light' : 'dark'} mode`}>
      <Icon name={dark ? 'sun' : 'moon'} />
      <span className="label">{dark ? 'Light' : 'Dark'}</span>
    </button>
  );
}

// Native dialog: the browser handles focus trapping, Escape and the backdrop.
export function Dialog({ title, onClose, children, actions }) {
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
  }, []);

  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-label={title}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onMouseDown={(e) => { if (e.target === ref.current) {
        const r = ref.current.getBoundingClientRect();
        const outside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
        if (outside) onClose();
      } }}
    >
      <h3>{title}</h3>
      {children}
      <div className="row">{actions}</div>
    </dialog>
  );
}

export function ConfirmDialog({ title, body, confirmLabel, danger = true, onConfirm, onClose }) {
  return (
    <Dialog
      title={title}
      onClose={onClose}
      actions={<>
        <button type="button" className="btn" onClick={onClose}>Cancel</button>
        <button type="button" className={`btn ${danger ? 'danger' : 'primary'}`} onClick={() => { onClose(); onConfirm(); }}>
          {confirmLabel}
        </button>
      </>}
    >
      <p className="mute">{body}</p>
    </Dialog>
  );
}

export function TaskRow({ title, done, onToggle, locked, children, extra }) {
  return (
    <div className={`task${done ? ' done' : ''}`} tabIndex={-1}>
      <button
        type="button"
        className="box"
        role="checkbox"
        aria-checked={!!done}
        aria-label={title}
        onClick={onToggle}
        disabled={locked}
      >
        <Icon name="check" />
      </button>
      <span className="name">{title}{extra}</span>
      {children}
    </div>
  );
}

export function FullPage({ children, top, className = '' }) {
  return (
    <div className={`center ${className}`}>
      <div className="top">{top || <ThemeButton />}</div>
      <main>{children}</main>
      <div />
    </div>
  );
}

export function Loading({ label }) {
  return (
    <div role="status" style={{ marginTop: 32 }}>
      <span className="spin" />
      <p className="mute">{label}</p>
    </div>
  );
}
