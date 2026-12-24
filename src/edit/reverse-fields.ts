export interface UndoConflict {
  path: string[];
  before: unknown;
  saved: unknown;
  current: unknown;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function canonical(value: unknown): string | undefined {
  return JSON.stringify(value, (_key, item: unknown) => isRecord(item)
    ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]]))
    : item);
}
export const equalValue = (left: unknown, right: unknown) => canonical(left) === canonical(right);

function identity(value: unknown): string | undefined {
  if (!isRecord(value)) return undefined;
  if (typeof value.tag === 'string') return value.tag;
  if (typeof value.dialect === 'string' && isRecord(value.node) && typeof value.node.tag === 'string') {
    return value.dialect + '/' + value.node.tag;
  }
}

/** Reverse authored values while preserving concurrent changes to independently identifiable fields. */
export function reverseFields(
  before: unknown, saved: unknown, current: unknown, path: string[],
  conflicts: UndoConflict[], restore: ReadonlySet<string>,
): unknown {
  if (equalValue(before, saved) || equalValue(before, current)) return current;
  if (equalValue(saved, current)) return before;
  if (isRecord(before) && isRecord(saved) && isRecord(current)) {
    const entries = new Set([...Object.keys(before), ...Object.keys(saved), ...Object.keys(current)]);
    return Object.fromEntries([...entries].flatMap((key) => {
      const result = reverseFields(before[key], saved[key], current[key], [...path, key], conflicts, restore);
      return result === undefined ? [] : [[key, result]];
    }));
  }
  if (Array.isArray(before) && Array.isArray(saved) && Array.isArray(current)) {
    const ids = before.map(identity);
    const currentIds = current.map(identity);
    const changed = ids.filter((_id, index) => !equalValue(before[index], saved[index]));
    const stableSlots = ids.length === saved.length && new Set(ids).size === ids.length &&
      ids.every((id, index) => id !== undefined && id === identity(saved[index])) &&
      changed.every((id) => currentIds.filter((currentId) => currentId === id).length === 1);
    if (stableSlots) {
      return current.map((value, position) => {
        const id = currentIds[position];
        const index = id === undefined ? -1 : ids.indexOf(id);
        return index < 0 ? value : reverseFields(before[index], saved[index], value, [...path, id!], conflicts, restore);
      });
    }
  }
  conflicts.push({ path, before, saved, current });
  return restore.has(JSON.stringify(path)) ? before : current;
}
