'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import styles from './PersonPanel.module.css';

const icons = {
  add: <path d="M15 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM19 8v6m-3-3h6" />,
  me: <path d="M15 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm6 0 2 2 5-5" />,
  details: <path d="M14 3H5v18h14V8l-5-5Zm0 0v5h5M9 12h6m-6 4h6" />,
  links: <path d="M9 3h6v6H9zM3 16h6v5H3zm12 0h6v5h-6zM12 9v3.5M6 16v-3.5h12V16" />,
};

function Icon({ name }: { name: keyof typeof icons }) {
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{icons[name]}</svg>;
}

export interface ActionTab {
  id: 'details' | 'links' | 'add' | 'merge' | 'remove';
  label: string;
  danger?: boolean;
  content: ReactNode;
}

export default function ActionTabs({ tabs, active, onChange, isMe, onToggleMe }: {
  tabs: ActionTab[];
  active: ActionTab['id'] | null;
  onChange: (id: ActionTab['id'] | null) => void;
  isMe: boolean;
  onToggleMe: () => void;
}) {
  const current = tabs.find((t) => t.id === active);
  const fromMenu = active === 'merge' || active === 'remove';
  const review = useRef<HTMLDivElement>(null);
  useEffect(() => { review.current?.focus(); }, [active]);
  return (
    <div className={styles.actions}>
      <div className={styles.toolbar} role="group" aria-label="Person actions">
        {tabs.map((t) => t.id !== 'merge' && t.id !== 'remove' && (
          <button
            key={t.id}
            type="button"
            className={t.id === 'add' ? styles.add : undefined}
            aria-expanded={t.id === active}
            aria-controls={t.id === active ? 'person-action' : undefined}
            onClick={() => onChange(t.id === active ? null : t.id)}
          ><Icon name={t.id} />{t.label}</button>
        ))}
        <button type="button" onClick={onToggleMe}>
          <Icon name="me" />{isMe ? "This isn't me" : 'This is me'}
        </button>
      </div>
      {current && <div className={styles.actionBody} data-danger={current.danger} id="person-action">
        {fromMenu && <div className={styles.review} ref={review} tabIndex={-1} role="group" aria-label={current.label}>
          <strong>{current.label}</strong>
          <button type="button" onClick={() => onChange(null)}>Close</button>
        </div>}
        {current.content}
      </div>}
    </div>
  );
}
