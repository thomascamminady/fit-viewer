/**
 * Reduce `length` consecutive samples to at most `maxPoints` buckets of (almost) equal size.
 * Returns the `[start, end)` index range of every bucket; the identity when no reduction is needed.
 */
export function bucketRanges(length: number, maxPoints: number): [number, number][] {
  const buckets = Math.max(1, Math.min(length, Math.floor(maxPoints)));
  const ranges: [number, number][] = [];
  for (let b = 0; b < buckets; b++) {
    const start = Math.floor((b * length) / buckets);
    const end = Math.floor(((b + 1) * length) / buckets);
    if (end > start) {
      ranges.push([start, end]);
    }
  }
  return ranges;
}

/** Mean of the non-null values in `values[start..end)`, or `null` if there are none. */
export function bucketMean(values: readonly (number | null)[], start: number, end: number): number | null {
  let sum = 0;
  let count = 0;
  for (let i = start; i < end; i++) {
    const v = values[i];
    if (v !== null && v !== undefined) {
      sum += v;
      count++;
    }
  }
  return count === 0 ? null : sum / count;
}

/** Keep every n-th element so that at most `maxPoints` remain, always keeping the last one. */
export function decimate<T>(items: readonly T[], maxPoints: number): T[] {
  if (items.length <= maxPoints || maxPoints < 2) {
    return items.slice();
  }
  const step = (items.length - 1) / (maxPoints - 1);
  const out: T[] = [];
  for (let i = 0; i < maxPoints; i++) {
    out.push(items[Math.round(i * step)]!);
  }
  return out;
}
