'use client';

import { useEffect, useRef, useState } from 'react';
import { searchPeople } from '@/app/editor/actions';
import type { SearchResult } from '@/edit/search';

type Found = { query: string; results: SearchResult[]; more: boolean; failed: boolean };
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The invitee's name, checked against the tree while it is typed. `person` is the record the invitation will be linked to. */
export default function InviteeName({ name, person, onChange }: {
  name: string;
  person: string | null;
  /** `checking` is true until the tree has answered for this name; the form must not be sent before that. */
  onChange: (name: string, person: string | null, checking: boolean) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const sequence = useRef(0);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (debounce.current) clearTimeout(debounce.current); }, []);
  const [found, setFound] = useState<Found | null>(null);

  async function search(value: string, request: number) {
    let next: Found;
    try { next = { query: value, failed: false, ...await searchPeople(value) }; }
    catch { next = { query: value, results: [], more: false, failed: true }; }
    // Only the answer for what is in the box now counts: not an earlier search, nor one the form has since been cleared of.
    if (request !== sequence.current || input.current?.value !== value) return;
    setFound(next);
    const exact = next.results.filter((r) => same(r.name, value));
    onChange(value, !next.more && exact.length === 1 ? exact[0].id : null, false);
  }

  function type(value: string) {
    onChange(value, null, !!value.trim());
    setFound(null);
    const request = ++sequence.current;
    if (debounce.current) clearTimeout(debounce.current);
    if (value.trim()) debounce.current = setTimeout(() => void search(value, request), 180);
  }

  const answer = !person && found && found.query === name ? found : null;
  return (
    <div className="invitee">
      <p>
        <label>Name <input ref={input} value={name} onChange={(e) => type(e.target.value)} required maxLength={100} autoComplete="off" /></label>
        <span role="status">
          {!person && !!name.trim() && found?.query !== name && <span className="help">Checking…</span>}
          {person && <span className="in-tree" role="img" aria-label="In the tree" title="In the tree">✓</span>}
          {answer && !answer.failed && !answer.results.length && <span className="not-in-tree"><span aria-hidden="true">✗</span> Not in the tree</span>}
          {answer && !!answer.results.length && <span className="help">Pick the right person</span>}
          {answer?.failed && <span className="help">Search is unavailable. Try again.</span>}
        </span>
      </p>
      {answer && !!answer.results.length && (
        <ul className="invitee-matches" role="listbox" aria-label="Matching people">
          {answer.results.map((r) => (
            <li key={r.id} role="option" aria-selected={false}>
              <button type="button" dir="auto" onClick={() => { sequence.current++; onChange(r.name, r.id, false); }}>
                {r.name}
                {!!r.parents.length && <small>Parents · {r.parents.join(', ')}</small>}
                {!!r.partners.length && <small>Partners · {r.partners.join(', ')}</small>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {answer?.more && <p className="help">Type more of the name to narrow the list.</p>}
    </div>
  );
}
