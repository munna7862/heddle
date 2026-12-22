import type { Grid } from "./grid.ts";
import type { Tiling } from "./draft.ts";

/** A stretch where one thread passes over or under several others without interlacing. */
export interface Float {
  /** Whether it is an end or a pick that floats. */
  readonly thread: "end" | "pick";
  /** The number of that end or pick, from 1. */
  readonly number: number;
  /** Where the float starts: a pick number for an end, an end number for a pick. */
  readonly start: number;
  /** How many threads it passes. `Infinity` if it never interlaces in a cloth that repeats. */
  readonly length: number;
  /** Which side of the cloth it shows on. */
  readonly side: "face" | "back";
}

/** Every float in the cloth, one-thread crossings included. */
export function* findFloats(grid: Grid, tiling: Tiling): Generator<Float> {
  for (let e = 0; e < grid.ends; e++) {
    for (const run of runs(grid.picks, (p) => grid.warpUp(p, e), tiling.acrossPicks)) {
      yield { thread: "end", number: e + 1, start: run.start + 1, length: run.length, side: run.value ? "face" : "back" };
    }
  }
  for (let p = 0; p < grid.picks; p++) {
    for (const run of runs(grid.ends, (e) => grid.warpUp(p, e), tiling.acrossEnds)) {
      yield { thread: "pick", number: p + 1, start: run.start + 1, length: run.length, side: run.value ? "back" : "face" };
    }
  }
}

/** A run of equal crossings. */
export interface Run {
  start: number;
  length: number;
  value: boolean;
}

/** Splits a line of crossings into runs of equal ones, joining the last to the first if it wraps. */
export function runs(size: number, at: (index: number) => boolean, wraps: boolean): Run[] {
  const found: Run[] = [];
  for (let i = 0; i < size; i++) {
    const value = at(i);
    const last = found.at(-1);
    if (last?.value === value) last.length++;
    else found.push({ start: i, length: 1, value });
  }
  if (!wraps) return found;
  const first = found[0]!;
  if (found.length === 1) return [{ ...first, length: Infinity }];
  const last = found.at(-1)!;
  if (last.value !== first.value) return found;
  last.length += first.length;
  return found.slice(1);
}
