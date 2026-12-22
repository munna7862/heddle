/**
 * Second opinions: the same questions the library answers, worked out in a
 * different way. They are slow or say less, but they share no code with it.
 */
import type { Grid } from "../../src/core/grid.ts";

/**
 * Clapham's test, in the form given by Rasmussen (2008).
 *
 * Sort the picks by how many squares are filled, fewest first, and the ends by
 * the same, most first. The cloth falls apart exactly when the first `s` picks
 * and first `t` ends satisfy an equality for some `s` and `t`.
 */
export function claphamHoldsTogether(grid: Grid): boolean {
  const { picks: m, ends: n } = grid;
  const rows = Array.from({ length: m }, (_, p) => count(n, (e) => grid.warpUp(p, e))).sort((a, b) => a - b);
  const columns = Array.from({ length: n }, (_, e) => count(m, (p) => grid.warpUp(p, e))).sort((a, b) => b - a);
  for (let s = 0; s <= m; s++) {
    for (let t = 0; t <= n; t++) {
      if ((s === 0 && t === 0) || (s === m && t === n)) continue;
      const value = t * (m - s) - sum(columns.slice(0, t)) + sum(rows.slice(0, s));
      if (value === 0) return false;
    }
  }
  return true;
}

/** Tries every way of lifting some threads off the rest. Only for tiny grids. */
export function bruteForceHoldsTogether(grid: Grid): boolean {
  const threads = grid.ends + grid.picks;
  const over = (a: number, b: number): boolean | undefined => {
    if (a < grid.ends === b < grid.ends) return undefined;
    return a < grid.ends ? grid.warpUp(b - grid.ends, a) : !grid.warpUp(a - grid.ends, b);
  };
  for (let top = 1; top < 2 ** threads - 1; top++) {
    let lifts = true;
    for (let a = 0; a < threads && lifts; a++) {
      if (!((top >> a) & 1)) continue;
      for (let b = 0; b < threads && lifts; b++) if (!((top >> b) & 1)) lifts = over(a, b) !== false;
    }
    if (lifts) return false;
  }
  return true;
}

function count(size: number, test: (index: number) => boolean): number {
  let total = 0;
  for (let i = 0; i < size; i++) if (test(i)) total++;
  return total;
}

function sum(values: readonly number[]): number {
  return values.reduce((a, b) => a + b, 0);
}
