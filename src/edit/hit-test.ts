import type { Layout } from '@/layout/types';

export type RelationshipTarget = { family: string; child?: string };
export type MenuTarget = { person: string } | RelationshipTarget | { candidates: RelationshipTarget[] };

export function relationshipAt(layout: Layout, x: number, y: number, radius: number): MenuTarget | null {
  const junctions = layout.junctions.filter((j) => Math.hypot(j.x - x, j.y - y) <= radius);
  if (junctions.length === 1) return { family: junctions[0].familyId };
  const targets = new Map<string, RelationshipTarget>();
  for (const line of layout.lines) {
    for (let index = 1; index < line.points.length; index++) {
      const [ax, ay] = line.points[index - 1];
      const [bx, by] = line.points[index];
      const px = Math.max(Math.min(ax, bx), Math.min(Math.max(ax, bx), x));
      const py = Math.max(Math.min(ay, by), Math.min(Math.max(ay, by), y));
      if (Math.hypot(px - x, py - y) > radius) continue;
      const child = line.kind === 'child' && layout.boxes.some((box) => box.personId === line.people[0]) ? line.people[0] : undefined;
      targets.set(JSON.stringify([line.familyId, child]), { family: line.familyId, child });
    }
  }
  const candidates = [...targets.values()];
  return candidates.length === 1 ? candidates[0] : candidates.length ? { candidates } : null;
}
