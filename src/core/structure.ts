import { runs, type Run } from "./floats.ts";
import { Grid } from "./grid.ts";
import { gcd } from "./math.ts";
import type { Draft, NumberSet } from "./draft.ts";
import { TILED, type Tiling } from "./weave.ts";

/** The smallest grid that tiles to make the same cloth. */
export function smallestRepeat(grid: Grid, tiling: Tiling = TILED): Grid {
  const columns = Array.from({ length: grid.ends }, (_, e) => grid.columnKey(e));
  const rows = Array.from({ length: grid.picks }, (_, p) => grid.rowKey(p));
  const ends = tiling.acrossEnds ? period(columns) : grid.ends;
  const picks = tiling.acrossPicks ? period(rows) : grid.picks;
  return new Grid(picks, ends, (p, e) => grid.warpUp(p, e));
}

/** The smallest number that divides the list's length and after which the list repeats. */
export function period(items: readonly string[]): number {
  const n = items.length;
  for (let size = 1; size < n; size++) {
    if (n % size === 0 && items.every((item, i) => item === items[i % size])) return size;
  }
  return n;
}

/**
 * The everyday name of a simple structure, or nothing if it is not one of them.
 *
 * All of these have the same rule: each pick is the one before it moved along by
 * a fixed step. A step of one gives a twill, and other steps give satins.
 */
export function nameStructure(grid: Grid): string | undefined {
  const repeat = smallestRepeat(grid);
  const n = repeat.ends;
  const basket = basketName(repeat);
  if (basket) return basket;
  if (n < 3 || repeat.picks !== n) return undefined;

  const step = steadyStep(repeat);
  if (step === undefined) return undefined;
  const up = Array.from({ length: n }, (_, e) => repeat.warpUp(0, e)).filter(Boolean).length;
  if (step === 1 || step === n - 1) return `${twillRatio(repeat)} twill`;
  if (gcd(step, n) !== 1 || (up !== 1 && up !== n - 1)) return undefined;
  const move = Math.min(step, n - step);
  return `${n}-shaft ${up === 1 ? "sateen" : "satin"}, move ${move}`;
}

/** Plain weave with each thread replaced by a group: basket weave if square, rib if not. */
function basketName(repeat: Grid): string | undefined {
  const across = runs(repeat.ends, (e) => repeat.warpUp(0, e), true);
  const along = runs(repeat.picks, (p) => repeat.warpUp(p, 0), true);
  const isEven = (line: Run[]): boolean => line.length === 2 && line[0]!.length === line[1]!.length;
  if (!isEven(across) || !isEven(along)) return undefined;
  // Every pick is the first one or its opposite, so two lines settle the whole grid.
  const corner = repeat.warpUp(0, 0);
  for (let p = 0; p < repeat.picks; p++) {
    const opposite = repeat.warpUp(p, 0) !== corner;
    for (let e = 0; e < repeat.ends; e++) {
      if (repeat.warpUp(p, e) !== (repeat.warpUp(0, e) !== opposite)) return undefined;
    }
  }
  const ends = across[0]!.length;
  const picks = along[0]!.length;
  if (ends === 1 && picks === 1) return "plain weave";
  if (ends === 1) return `${picks}/${picks} warp rib`;
  if (picks === 1) return `${ends}/${ends} weft rib`;
  return ends === picks ? `${ends}/${ends} basket weave` : `${ends}/${picks} basket weave`;
}

/** The step by which every pick is the one before it moved along, if there is one. */
function steadyStep(grid: Grid): number | undefined {
  const n = grid.ends;
  for (let step = 1; step < n; step++) {
    let holds = true;
    for (let p = 0; p < grid.picks && holds; p++) {
      const next = (p + 1) % grid.picks;
      for (let e = 0; e < n && holds; e++) holds = grid.warpUp(next, (e + step) % n) === grid.warpUp(p, e);
    }
    if (holds) return step;
  }
  return undefined;
}

/** A twill's overs and unders along one end, such as `2/2` or `3/1/1/3`. */
function twillRatio(repeat: Grid): string {
  const line = runs(repeat.picks, (p) => repeat.warpUp(p, 0), true);
  const fromOver = line[0]!.value ? line : [...line.slice(1), line[0]!];
  return largestRotation(fromOver.map((run) => run.length)).join("/");
}

/** Turns pairs of numbers round to the order that reads largest first, so one twill has one name. */
function largestRotation(counts: readonly number[]): readonly number[] {
  let best = counts;
  for (let shift = 2; shift < counts.length; shift += 2) {
    const turned = [...counts.slice(shift), ...counts.slice(0, shift)];
    const difference = turned.map((v, i) => v - best[i]!).find((d) => d !== 0) ?? 0;
    if (difference > 0) best = turned;
  }
  return best;
}

/**
 * The two sets of shafts that weave plain weave on this threading, if any do.
 *
 * Many patterned cloths need a plain weave pick between pattern picks, or a
 * plain weave hem, and not every threading can give one.
 */
export function tabbyShafts(draft: Draft, tiling: Tiling): readonly [NumberSet, NumberSet] | undefined {
  const { threading } = draft;
  if (threading.length < 2 || (tiling.acrossEnds && threading.length % 2 === 1)) return undefined;
  const odd = new Set<number>();
  const even = new Set<number>();
  for (const [i, shafts] of threading.entries()) {
    if (shafts.length === 0) return undefined;
    for (const shaft of shafts) (i % 2 === 0 ? odd : even).add(shaft);
  }
  if (threading.some((shafts) => shafts.some((shaft) => odd.has(shaft) && even.has(shaft)))) return undefined;
  const sorted = (set: Set<number>): number[] => [...set].sort((a, b) => a - b);
  return [sorted(odd), sorted(even)];
}
