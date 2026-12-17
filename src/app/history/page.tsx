import { connection } from 'next/server';
import { listHistory } from '@/server/dal/history';
import { asMember } from '@/server/dal/session';
import { canReverseLatest } from '@/server/dal/undo';
import UndoButton from '@/ui/editor/UndoButton';
import Shell from '@/ui/Shell';

export default async function Page() {
  await connection();
  return (
    <Shell current="history" title="History">
      {async ({ can }) => {
        const rows = await asMember((d, m) => listHistory(d, m));
        if (rows.length === 0) return <p>Nothing has been changed yet.</p>;
        const latest = rows.find((row) => row.kind !== 'access');
        return (
          <table>
            <thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.actionId}>
                  <td>{r.at.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</td>
                  <td dir="auto">{r.memberName}</td><td dir="auto">{r.summary}
                    {r === latest && canReverseLatest(r.kind, can.includes('merge')) && <UndoButton id={r.actionId} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        );
      }}
    </Shell>
  );
}
