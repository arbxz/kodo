/**
 * Fractional positions: order keys compared as strings, so a move writes only
 * the moved row. Keys use digits 0-9a-z and never end in "0", which keeps a key
 * strictly between any two neighbours available.
 */
const DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz";
const BASE = DIGITS.length;

function digit(s: string, i: number): number {
  return i < s.length ? DIGITS.indexOf(s[i]) : 0;
}

/** A key strictly between a and b (a < b). null a = before b; null b = after a. */
export function between(a: string | null, b: string | null): string {
  const lo = a ?? "";
  if (b !== null && lo >= b) throw new Error(`between: "${lo}" is not before "${b}"`);
  let out = "";
  for (let i = 0; ; i++) {
    const x = digit(lo, i);
    const y = b === null ? BASE : i < b.length ? digit(b, i) : BASE;
    if (y - x > 1) return out + DIGITS[Math.floor((x + y) / 2)];
    out += DIGITS[x];
    // From here on b no longer bounds us if we already sit below it.
    if (b !== null && y > x) b = null;
  }
}

/** n increasing keys, evenly spread, for seeding a list. */
export function spread(n: number): string[] {
  const keys: string[] = [];
  let prev: string | null = null;
  for (let i = 0; i < n; i++) {
    prev = between(prev, null);
    keys.push(prev);
  }
  return keys;
}
