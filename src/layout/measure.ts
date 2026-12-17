/** An estimate of text size, the same in tests and on screen (a 12 px font). */
const CHAR = 7.5;
const PAD = 16;
const LINE = 18;

export function labelSize(text: string, maxLines: 1 | 2): { lines: string[]; w: number; h: number } {
  let lines = [text];
  if (maxLines === 2 && text.length > 24) {
    let best = -1;
    let bestMax = Infinity;
    for (let i = 0; i < text.length; i++) {
      if (text[i] !== ' ') continue;
      const m = Math.max(i, text.length - i - 1);
      if (m < bestMax) { bestMax = m; best = i; }
    }
    if (best < 0) best = Math.floor(text.length / 2);
    const rest = text[best] === ' ' ? best + 1 : best;
    lines = [text.slice(0, best), text.slice(rest)];
  }
  const longest = Math.max(...lines.map((l) => l.length));
  return { lines, w: longest * CHAR + PAD, h: lines.length * LINE };
}
