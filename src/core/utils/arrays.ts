/** Copies no more than `limit` entries from an array-like collection. */
export function takeArrayLike<T>(source: ArrayLike<T>, limit: number): T[] {
  const result: T[] = [];
  const length = Math.min(source.length, limit);
  for (let index = 0; index < length; index += 1) result.push(source[index]);
  return result;
}
