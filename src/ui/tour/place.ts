export interface Box { left: number; top: number; width: number; height: number }
type Size = { width: number; height: number };

const GAP = 12;
const within = (value: number, max: number) => Math.max(GAP, Math.min(value, max));

/** Where the card goes: below its target, else above, left or right, else along the bottom. Centred when there is no target. */
export function placeCard(target: Box | null, card: Size, view: Size): { left: number; top: number } {
  if (!target) return { left: (view.width - card.width) / 2, top: (view.height - card.height) / 2 };
  const maxLeft = view.width - card.width - GAP, maxTop = view.height - card.height - GAP;
  const below = target.top + target.height + GAP, above = target.top - GAP - card.height;
  const before = target.left - GAP - card.width, after = target.left + target.width + GAP;
  if (below <= maxTop) return { left: within(target.left, maxLeft), top: Math.max(GAP, below) };
  if (above >= GAP) return { left: within(target.left, maxLeft), top: Math.min(above, maxTop) };
  if (before >= GAP) return { left: before, top: within(target.top, maxTop) };
  if (after <= maxLeft) return { left: after, top: within(target.top, maxTop) };
  return { left: within((view.width - card.width) / 2, maxLeft), top: Math.max(GAP, maxTop) };
}
