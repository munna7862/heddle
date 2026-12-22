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

/** A random draft that could be written down: every shaft and treadle it uses exists. */
export function randomDraft(random: Random): Draft {
  const shafts = random.int(1, 8);
  const treadles = random.int(1, 8);
  const some = (most: number, chance: number): number[] =>
    Array.from({ length: most }, (_, i) => i + 1).filter(() => random.bool(chance));
  // Real drafts are full of repeats and runs, so mix those in with the noise.
  const steps = (most: number): number[][] => {
    const made: number[][] = [];
    while (made.length < random.int(1, 30)) {
      const start = random.int(1, most);
      const run = random.list(random.int(1, most - start + 1), (i) => [start + i]);
      const piece = random.bool(0.3) ? [some(most, 0.3)] : random.bool() ? run : run.toReversed();
      for (let times = random.pick([1, 1, 2, 4]); times > 0; times--) made.push(...piece);
    }
    return made;
  };
  const colours = (): string[] =>
    random.list(random.int(1, 6), () => random.pick(["#2f3e75", "#f3ead7", "#123456", "#000000", "#a4472c"]));
  const plan = random.bool(0.3);
  return {
    title: random.pick(["", "Rose", 'Say "hi" \\ there', "గళ్ళు"]),
    notes: random.list(random.int(0, 2), (i) => `Note ${i}`),
    shafts,
    treadles: plan ? 0 : treadles,
    shed: random.pick(["rising", "sinking"]),
    threading: steps(shafts),
    lift: plan
      ? { kind: "plan", plan: steps(shafts) }
      : { kind: "treadles", tieup: random.list(treadles, () => some(shafts, 0.4)), treadling: steps(treadles) },
    warp: colours(),
    weft: colours(),
    ...(random.bool(0.3) ? { ends: random.int(1, 90) } : {}),
    ...(random.bool(0.3) ? { picks: random.int(1, 90) } : {}),
    ...(random.bool(0.3) ? { maxFloat: random.int(1, 9) } : {}),
    ...(random.bool(0.2) ? { layers: random.int(1, 3) } : {}),
  };
}
