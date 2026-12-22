/**
 * The draft: everything a loom needs to know to weave a cloth.
 *
 * Shafts, treadles, ends and picks are numbered from 1 in anything a person
 * reads or writes, and in the values held here. Positions in arrays start at 0,
 * so `threading[0]` is end 1.
 */

import { lcm } from "./math.ts";

/** A colour as `#rrggbb`, in lower case. */
export type Colour = string;

/** A set of shafts or treadles, in ascending order without repeats. Empty means none. */
export type NumberSet = readonly number[];

/** Shafts are moved by pressing treadles that are tied to them. */
export interface TreadleLift {
  readonly kind: "treadles";
  /** For each treadle, the shafts tied to it. */
  readonly tieup: readonly NumberSet[];
  /** For each pick in the repeat, the treadles pressed. */
  readonly treadling: readonly NumberSet[];
}

/** Shafts are moved directly, pick by pick. */
export interface PlanLift {
  readonly kind: "plan";
  /** For each pick in the repeat, the shafts moved. */
  readonly plan: readonly NumberSet[];
}

export interface Draft {
  readonly title: string;
  readonly notes: readonly string[];
  readonly shafts: number;
  readonly treadles: number;
  /** Whether moving a shaft raises it (`rising`) or lowers it (`sinking`). */
  readonly shed: "rising" | "sinking";
  /** For each end in the repeat, the shafts it is threaded through. Nearly always one. */
  readonly threading: readonly NumberSet[];
  readonly lift: TreadleLift | PlanLift;
  /** Colours of the ends, repeating to fill the width. */
  readonly warp: readonly Colour[];
  /** Colours of the picks, repeating to fill the length. */
  readonly weft: readonly Colour[];
  /** Width of the whole cloth, if the weaver chose one. See `clothSize`. */
  readonly ends?: number;
  /** Length of the whole cloth, if the weaver chose one. */
  readonly picks?: number;
  /** The longest float the weaver will accept, if they said. */
  readonly maxFloat?: number;
  /** How many separate cloths the weaver means to make. Left out, one. */
  readonly layers?: number;
}

export const DEFAULT_WARP: Colour = "#2f3e75";
export const DEFAULT_WEFT: Colour = "#f3ead7";

/** Number of picks in the treadling or lift plan before it repeats. */
export function pickRepeat(draft: Draft): number {
  return draft.lift.kind === "treadles" ? draft.lift.treadling.length : draft.lift.plan.length;
}

/**
 * The size of the whole cloth. Where the weaver chose none, it is the smallest
 * one in which the structure and the colours finish a repeat together.
 */
export function clothSize(draft: Draft): { ends: number; picks: number } {
  return {
    ends: draft.ends ?? lcm(draft.threading.length, draft.warp.length),
    picks: draft.picks ?? lcm(pickRepeat(draft), draft.weft.length),
  };
}

/** Which way the structure tiles: whether the last thread sits next to the first of a new repeat. */
export interface Tiling {
  readonly acrossEnds: boolean;
  readonly acrossPicks: boolean;
}

/**
 * How much of the cloth the checks have to look at.
 *
 * A draft is a repeat, so one repeat stands for the whole cloth. If the weaver
 * asked for a cloth of less than two, then it is looked at as it is, since a
 * float cannot run on into a repeat that is not there.
 */
export function pieceToCheck(draft: Draft): { ends: number; picks: number; tiling: Tiling } {
  const [endRepeat, picksInRepeat] = [draft.threading.length, pickRepeat(draft)];
  const { ends = Infinity, picks = Infinity } = draft;
  const tiling = { acrossEnds: ends >= endRepeat * 2, acrossPicks: picks >= picksInRepeat * 2 };
  return { ends: tiling.acrossEnds ? endRepeat : ends, picks: tiling.acrossPicks ? picksInRepeat : picks, tiling };
}

/** Sorts a list of numbers and drops repeats and zeros. */
export function numberSet(values: Iterable<number>): NumberSet {
  return [...new Set(values)].filter((v) => v !== 0).sort((a, b) => a - b);
}

/** The shafts moved on each pick of the repeat, however the draft describes them. */
export function liftPlan(draft: Draft): NumberSet[] {
  const { lift } = draft;
  if (lift.kind === "plan") return [...lift.plan];
  // A repeated pick is the same object as the first one, so each is worked out once.
  const known = new Map<NumberSet, NumberSet>();
  return lift.treadling.map((pressed) => {
    let moved = known.get(pressed);
    if (!moved) {
      const shafts = new Set<number>();
      for (const treadle of pressed) for (const shaft of lift.tieup[treadle - 1] ?? []) shafts.add(shaft);
      moved = numberSet(shafts);
      known.set(pressed, moved);
    }
    return moved;
  });
}

/** The item at `index` of a list that repeats forever. The list must not be empty. */
export function cycle<T>(items: readonly T[], index: number): T {
  return items[index % items.length] as T;
}

/** How many ends or picks use each colour, in order of first use. */
export function colourCounts(colours: readonly Colour[], total: number): Map<Colour, number> {
  const counts = new Map<Colour, number>();
  for (let i = 0; i < total; i++) {
    const colour = cycle(colours, i);
    counts.set(colour, (counts.get(colour) ?? 0) + 1);
  }
  return counts;
}
