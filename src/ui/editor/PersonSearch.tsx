'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { searchPeople } from '@/app/editor/actions';
import type { SearchResult } from '@/edit/search';

export default function PersonSearch({ onSelect }: { onSelect?: (id: string) => void }) {
  const router = useRouter();
  const listId = useId();
  const sequence = useRef(0);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (debounce.current) clearTimeout(debounce.current); }, []);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [message, setMessage] = useState('');

  async function load(value: string, nextPage = 0) {
    const request = ++sequence.current;
    setOpen(!!value.trim());
    setActive(-1);
    setMore(false);
    if (!nextPage) setResults([]);
    if (!value.trim()) return;
    setMessage('Searching…');
    try {
      const response = await searchPeople(value, nextPage);
      if (request !== sequence.current) return;
      setResults((previous) => nextPage ? [...previous, ...response.results] : response.results);
      setPage(nextPage);
      setMore(response.more);
      setMessage(response.results.length ? '' : 'No matching people');
    } catch {
      if (request === sequence.current) setMessage('Search is unavailable. Try again.');
    }
  }

  function choose(id: string) {
    sequence.current++;
    setOpen(false);
    setQuery('');
    if (onSelect) onSelect(id);
    else router.push('/?person=' + encodeURIComponent(id));
  }

  return (
    <div className="person-search" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      <input type="search" role="combobox" aria-label="Find a person" placeholder="Find a person"
        aria-controls={listId} aria-expanded={open} aria-autocomplete="list"
        aria-activedescendant={open && active >= 0 ? listId + '-' + active : undefined}
        value={query} maxLength={160} onChange={(event) => {
          setQuery(event.target.value);
          if (debounce.current) clearTimeout(debounce.current);
          const value = event.target.value;
          sequence.current++;
          setResults([]);
          setActive(-1);
          setMore(false);
          setOpen(!!value.trim());
          setMessage(value.trim() ? 'Searching…' : '');
          debounce.current = setTimeout(() => void load(value), 180);
        }} onKeyDown={(event) => {
          if (event.key === 'Escape') { setOpen(false); return; }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setOpen(true);
            const step = event.key === 'ArrowDown' ? 1 : -1;
            if (results.length) setActive((index) => Math.max(0, Math.min(results.length - 1, index + step)));
          }
          if (event.key === 'Enter' && open && results[active]) {
            event.preventDefault();
            choose(results[active].id);
          }
        }} />
      <div className="person-search-results" hidden={!open}>
        <div role="status">{message}</div>
        <ul id={listId} role="listbox" aria-label="Matching people">
          {results.map((person, index) => (
            <li key={person.id} id={listId + '-' + index} role="option" aria-selected={active === index}>
              <button type="button" tabIndex={-1} dir="auto" onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(person.id)}>
                {person.name}
                {!!person.parents.length && <small>Parents · {person.parents.join(', ')}</small>}
                {!!person.partners.length && <small>Partners · {person.partners.join(', ')}</small>}
              </button>
            </li>
          ))}
        </ul>
        {more && <button type="button" onClick={() => void load(query, page + 1)}>More results</button>}
      </div>
    </div>
  );
}
