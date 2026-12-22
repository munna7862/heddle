import type { Draft, NumberSet } from "../../src/core/draft.ts";
import { Grid } from "../../src/core/grid.ts";
import type { Random } from "./random.ts";

/** A draft for tests. Anything not given is as plain as possible. */
export function makeDraft(parts: Partial<Draft> & { threading: Draft["threading"]; lift: Draft["lift"] }): Draft {
  return {
    title: "",
    notes: [],
    shafts: Math.max(1, ...parts.threading.flat()),
    treadles: parts.lift.kind === "treadles" ? parts.lift.tieup.length : 0,
    shed: "rising",
    warp: ["#000000"],
    weft: ["#ffffff"],
    ...parts,
  };
}

/** Turns `[1, 2, [1, 3]]` into sets. */
export function sets(...values: (number | number[])[]): NumberSet[] {
  return values.map((v) => (Array.isArray(v) ? v : v === 0 ? [] : [v]));
}

export function randomGrid(random: Random, maxPicks: number, maxEnds: number): Grid {
  const picks = random.int(1, maxPicks);
  const ends = random.int(1, maxEnds);
  const fill = random.pick([0.2, 0.5, 0.8]);
  const cells = random.list(picks * ends, () => random.bool(fill));
  return new Grid(picks, ends, (p, e) => cells[p * ends + e]!);
}

/** The grid whose squares are the bits of a number. */
export function gridFromBits(picks: number, ends: number, bits: number): Grid {
  return new Grid(picks, ends, (p, e) => ((bits >> (p * ends + e)) & 1) === 1);
}
