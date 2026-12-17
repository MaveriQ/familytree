'use client';

import type { ReactNode } from 'react';
import { relationToMe } from '@/domain/relation';
import { childrenOf, familiesAsChild, partnersOf, siblingsOf } from '@/domain/tree';
import type { Person, Tree } from '@/domain/types';

const SEX: Record<Person['sex'], string> = { male: 'Male', female: 'Female', other: 'Other', unknown: 'Not known' };
const STATUS: Record<Person['living'], string> = { living: 'Living', deceased: 'Deceased', 'not-sure': 'Not sure' };

export interface PersonPanelProps {
  tree: Tree;
  personId: string;
  me: string | null;
  onSelect: (id: string) => void;
  onSetMe: (id: string | null) => void;
  /** Tapping the name, used to open the panel on a phone. */
  onHeadingClick?: () => void;
  /** Whether the phone panel is open, for the heading button. */
  open?: boolean;
  children?: ReactNode;
}

function People({ tree, ids, onSelect }: { tree: Tree; ids: string[]; onSelect: (id: string) => void }) {
  if (!ids.length) return <p>None recorded</p>;
  return (
    <ul className="people">
      {ids.map((id) => (
        <li key={id}><button type="button" onClick={() => onSelect(id)} dir="auto">{tree.people.get(id)?.name ?? id}</button></li>
      ))}
    </ul>
  );
}

export default function PersonPanel({ tree, personId, me, onSelect, onSetMe, onHeadingClick, open, children }: PersonPanelProps) {
  const p = tree.people.get(personId);
  if (!p) return null;
  const parents = [...new Set(familiesAsChild(tree, personId).flatMap((f) => f.partners))];
  const relation = me && me !== personId ? relationToMe(tree, me, personId) : null;
  return (
    <>
      <h2 dir="auto">
        {onHeadingClick
          ? <button type="button" className="heading-button" aria-expanded={open ?? false} onClick={onHeadingClick}>{p.name}</button>
          : p.name}
      </h2>
      {p.otherNames.length > 0 && <p dir="auto">Also known as {p.otherNames.join(', ')}</p>}
      <dl>
        <dt>Sex</dt><dd>{SEX[p.sex]}</dd>
        <dt>Status</dt><dd>{STATUS[p.living]}</dd>
      </dl>
      {me === personId ? (
        <div className="relation"><strong>This is you</strong></div>
      ) : relation ? (
        <div className="relation">
          <small>Relationship to me</small>
          <strong>{relation}</strong>
        </div>
      ) : null /* nothing is shown when no relationship is worked out */}
      {me === personId
        ? <button type="button" className="link" onClick={() => onSetMe(null)}>This isn&apos;t me</button>
        : <button type="button" className="primary" onClick={() => onSetMe(personId)}>This is me</button>}
      {children}
      <h3>Parents</h3><People tree={tree} ids={parents} onSelect={onSelect} />
      <h3>Spouses and partners</h3><People tree={tree} ids={partnersOf(tree, personId)} onSelect={onSelect} />
      <h3>Brothers and sisters</h3><People tree={tree} ids={siblingsOf(tree, personId)} onSelect={onSelect} />
      <h3>Children</h3><People tree={tree} ids={childrenOf(tree, personId)} onSelect={onSelect} />
    </>
  );
}
