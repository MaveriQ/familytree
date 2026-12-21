import { connection } from 'next/server';
import { listHistory } from '@/server/dal/history';
import { asMember } from '@/server/dal/session';
import { canReviewUndo } from '@/server/dal/undo';
import UndoButton from '@/ui/editor/UndoButton';
import Shell from '@/ui/Shell';

export default async function Page() {
  await connection();
  return (
    <Shell current="history" title="History">
      {async ({ can }) => {
        const rows = await asMember((d, m) => listHistory(d, m));
        if (rows.length === 0) return <p>Nothing has been changed yet.</p>;
        return (
          <table>
            <thead><tr><th>When</th><th>Entered by</th><th>What</th><th>Information source</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.actionId}>
                  <td>{r.at.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</td>
                  <td dir="auto">{r.memberName}</td><td dir="auto">{r.summary}
                    {!r.reversedBy && canReviewUndo(r.kind, can.includes('merge')) && <UndoButton id={r.actionId} />}
                    {r.reversedBy && <small>Undone by change {r.reversedBy}</small>}
                  </td>
                  <td dir="auto">{r.informationSource ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        );
      }}
    </Shell>
  );
}
