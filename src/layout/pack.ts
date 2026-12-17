/**
 * Keeps the order given and returns centres as close as possible to `want`
 * (least squares) without overlapping, by pooling neighbours that collide.
 */
export function packRow(items: { width: number; want: number }[], gap: number): number[] {
  const n = items.length;
  if (n === 0) return [];
  // offset[i]: the least distance from the first centre to centre i
  const offset: number[] = [0];
  for (let i = 1; i < n; i++) offset.push(offset[i - 1] + (items[i - 1].width + items[i].width) / 2 + gap);
  // Centres minus offsets must not go down: isotonic regression by pooling adjacent violators.
  const blocks: { sum: number; count: number }[] = [];
  items.forEach((it, i) => {
    blocks.push({ sum: it.want - offset[i], count: 1 });
    while (blocks.length > 1) {
      const b = blocks[blocks.length - 1], a = blocks[blocks.length - 2];
      if (a.sum / a.count <= b.sum / b.count) break;
      blocks.splice(blocks.length - 2, 2, { sum: a.sum + b.sum, count: a.count + b.count });
    }
  });
  const out: number[] = [];
  let i = 0;
  for (const b of blocks) for (let k = 0; k < b.count; k++, i++) out.push(b.sum / b.count + offset[i]);
  return out;
}
