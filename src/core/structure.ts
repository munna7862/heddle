import { runs, type Run } from "./floats.ts";
import { Grid } from "./grid.ts";
import { gcd } from "./math.ts";
import { numberSet, type Draft, type NumberSet } from "./draft.ts";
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
 * The grid has to be the smallest repeat of a cloth that tiles.
 *
 * All of these have the same rule: each pick is the one before it moved along by
 * a fixed step. A step of one gives a twill, and other steps give satins.
 */
export function nameStructure(repeat: Grid): string | undefined {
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
function steadyStep(repeat: Grid): number | undefined {
  const n = repeat.ends;
  // Every pick would be the first one moved along, and the first one does not
  // repeat within itself or this would not be the smallest repeat. So at most one
  // step turns the first pick into the second, and only that one needs checking.
  const second = repeat.rowKey(1 % repeat.picks);
  const step = (second + second).indexOf(repeat.rowKey(0));
  if (step <= 0) return undefined;
  for (let p = 0; p < repeat.picks; p++) {
    const next = (p + 1) % repeat.picks;
    for (let e = 0; e < n; e++) if (repeat.warpUp(next, (e + step) % n) !== repeat.warpUp(p, e)) return undefined;
  }
  return step;
}

/** A twill's overs and unders in the order of its shafts, such as `2/2` or `3/1/1/3`. */
function twillRatio(repeat: Grid): string {
  const line = runs(repeat.ends, (e) => repeat.warpUp(0, e), true);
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
export function tabbyShafts(draft: Draft): readonly [NumberSet, NumberSet] | undefined {
  const ends = clothEnds(draft);
  const sides = [new Set<number>(), new Set<number>()] as const;
  for (const [i, shafts] of ends.entries()) for (const shaft of shafts) sides[i % 2 === 0 ? 0 : 1].add(shaft);
  const [odd, even] = sides;
  const lifts = [numberSet([...odd].filter((s) => !even.has(s))), numberSet([...even].filter((s) => !odd.has(s)))] as const;
  // Every end needs a shaft that moves it without moving its neighbours.
  const works = ends.every((shafts, i) => shafts.some((shaft) => lifts[i % 2 === 0 ? 0 : 1].includes(shaft)));
  return works && ends.length > 1 ? lifts : undefined;
}

/** The ends to look at: the cloth itself if it is short, or enough repeats to come back to an odd end. */
function clothEnds(draft: Draft): readonly NumberSet[] {
  const { threading, ends = Infinity } = draft;
  return ends <= threading.length ? threading.slice(0, ends) : [...threading, ...threading].slice(0, ends);
}
