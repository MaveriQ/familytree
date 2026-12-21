'use client';

import type { ReactNode } from 'react';
import { relationToMe } from '@/domain/relation';
import { childrenOf, familiesAsChild, partnersOf, siblingsOf } from '@/domain/tree';
import type { Person, Tree } from '@/domain/types';
import styles from './PersonPanel.module.css';

const SEX: Record<Person['sex'], string> = { male: 'Male', female: 'Female', other: 'Other', unknown: 'Sex unknown' };
const STATUS: Record<Person['living'], string> = { living: 'Living', deceased: 'Deceased', 'not-sure': 'Status unknown' };

export interface PersonPanelProps {
  tree: Tree;
  personId: string;
  me: string | null;
  onSelect: (id: string) => void;
  onHeadingClick: () => void;
  open: boolean;
  more: ReactNode;
  children: ReactNode;
}

function Initials({ name, sex }: { name: string; sex?: Person['sex'] }) {
  const words = name.trim().split(/\s+/);
  const initials = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  return <span aria-hidden="true" className={styles.initials} data-sex={sex} dir="auto">
    {initials.map((word) => Array.from(word)[0]).join('')}
  </span>;
}

function People({ label, tree, ids, onSelect }: {
  label: string; tree: Tree; ids: string[]; onSelect: (id: string) => void;
}) {
  return (
    <section className={styles.group}>
      <h3>{label} <span>{ids.length}</span></h3>
      {ids.length === 0 ? <p>None recorded</p> : (
        <ul>
          {ids.map((id) => {
            const person = tree.people.get(id);
            const name = person?.name ?? id;
            return <li key={id}>
              <button type="button" onClick={() => onSelect(id)}>
                <Initials name={name} sex={person?.sex} />
                <bdi>{name}</bdi>
                <span className={styles.chevron} aria-hidden="true" />
              </button>
            </li>;
          })}
        </ul>
      )}
    </section>
  );
}

export default function PersonPanel({ tree, personId, me, onSelect, onHeadingClick, open, more, children }: PersonPanelProps) {
  const p = tree.people.get(personId);
  if (!p) return null;
  const parents = [...new Set(familiesAsChild(tree, personId).flatMap((f) => f.partners))];
  const relation = me && me !== personId ? relationToMe(tree, me, personId) : null;
  return (
    <>
      <header className={styles.profile}>
        <Initials name={p.name} />
        <div className={styles.identity}>
          <h2>
            <bdi className={styles.desktopName}>{p.name}</bdi>
            <button type="button" className={styles.toggle} aria-expanded={open} aria-controls="person-info" onClick={onHeadingClick}>
              <bdi>{p.name}</bdi><span className={styles.chevron} aria-hidden="true" />
            </button>
          </h2>
          <dl>
            <dt className="sr-only">Sex</dt><dd>{SEX[p.sex]}</dd>
            <dt className="sr-only">Status</dt><dd>{STATUS[p.living]}</dd>
          </dl>
        </div>
        {more}
      </header>
      <div id="person-info" className={styles.info} data-open={open}>
        {p.otherNames.length > 0 && <p className={styles.alias}>Also known as <bdi>{p.otherNames.join(', ')}</bdi></p>}
        {me === personId ? (
          <div className={styles.relation}><strong>This is you</strong></div>
        ) : relation ? (
          <div className={styles.relation}>
            <small>Relationship to me</small>
            <strong>{relation}</strong>
          </div>
        ) : null}
        {children}
        <People label="Parents" tree={tree} ids={parents} onSelect={onSelect} />
        <People label="Spouses and partners" tree={tree} ids={partnersOf(tree, personId)} onSelect={onSelect} />
        <People label="Brothers and sisters" tree={tree} ids={siblingsOf(tree, personId)} onSelect={onSelect} />
        <People label="Children" tree={tree} ids={childrenOf(tree, personId)} onSelect={onSelect} />
      </div>
    </>
  );
}
