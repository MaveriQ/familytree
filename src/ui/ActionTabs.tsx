'use client';

import type { ReactNode } from 'react';

export interface ActionTab {
  id: string;
  label: string;
  /** Styled as a destructive action. */
  danger?: boolean;
  content: ReactNode;
}

/** A row of toggle buttons; the chosen one shows its content in a card underneath. Only one is open at a time. */
export default function ActionTabs({ tabs, active, onChange, label }: {
  tabs: ActionTab[];
  active: string | null;
  onChange: (id: string | null) => void;
  label: string;
}) {
  const current = tabs.find((t) => t.id === active);
  return (
    <div className="action-tabs">
      <div className="action-tab-row" role="group" aria-label={label}>
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`action-tab${t.danger ? ' danger' : ''}${t.id === active ? ' on' : ''}`}
            aria-expanded={t.id === active}
            aria-controls={`action-tab-${t.id}`}
            onClick={() => onChange(t.id === active ? null : t.id)}
          >{t.label}</button>
        ))}
      </div>
      {current && <div className={`action-body${current.danger ? ' danger' : ''}`} id={`action-tab-${current.id}`}>{current.content}</div>}
    </div>
  );
}
