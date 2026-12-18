'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { saveParentLink } from '@/app/editor/actions';
import type { ParentLink } from '@/domain/types';
import { PARENT_LINKS, PARENT_LINK_LABELS } from '@/edit/relative';

export default function ParentLinkForm({ family, child, name, current, version }: {
  family: string; child: string; name: string; current: ParentLink; version: number;
}) {
  const router = useRouter();
  const [choice, setChoice] = useState<ParentLink>(current);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  return <form className="editor-fields" onSubmit={(event) => {
    event.preventDefault();
    setBusy(true);
    void saveParentLink(family, child, choice, version).then((result) => {
      setMessage(result.ok ? 'Parent relationship saved.' : result.error);
      if (result.ok) router.refresh();
    }).catch(() => setMessage('The relationship could not be saved.')).finally(() => setBusy(false));
  }}>
    <label>Parent relationship for {name}
      <select value={choice} onChange={(event) => setChoice(event.target.value as ParentLink)}>
        {PARENT_LINKS.map((link) => <option key={link} value={link}>{PARENT_LINK_LABELS[link]}</option>)}
      </select>
    </label>
    <button type="submit" disabled={busy || choice === current}>Save parent relationship</button>
    {message && <p role="status">{message}</p>}
  </form>;
}
