'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { markSelectedDeceased } from '@/app/living/actions';

interface Row { id: string; name: string; context: string; status: 'living' | 'not-sure' }

export default function LivingList({ rows, based }: { rows: Row[]; based: number }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const mark = () => start(async () => {
    const r = await markSelectedDeceased([...picked], based);
    setMessage(r.message);
    setPicked(new Set());
    router.refresh();
  });
  return (
    <div>
      <p>Marking someone as deceased shows their details to view-only members. People are shown here until you do.</p>
      {message && <p role="status"><strong>{message}</strong></p>}
      {rows.length === 0 ? <p>Everyone in the tree is recorded as deceased.</p> : (
        <table>
          <thead><tr><th><span className="sr">Mark</span></th><th>Name</th><th>Who</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td><input type="checkbox" aria-label={`Mark ${r.name} as deceased`} checked={picked.has(r.id)}
                  onChange={(e) => setPicked((s) => { const n = new Set(s); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n; })} /></td>
                <td dir="auto">{r.name}</td><td dir="auto">{r.context}</td><td>{r.status === 'living' ? 'Living' : 'Not sure'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <button type="button" className="primary" disabled={picked.size === 0 || pending} onClick={mark}>Mark selected as deceased</button>
    </div>
  );
}
