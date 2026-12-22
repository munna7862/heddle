import { cycle, liftPlan, pickRepeat, type Draft } from "./draft.ts";
import { Grid } from "./grid.ts";

/** Works out the drawdown for a stretch of cloth. By default, one repeat of the structure. */
export function weave(draft: Draft, picks = pickRepeat(draft), ends = draft.threading.length): Grid {
  const lifts = liftPlan(draft).map((shafts) => new Set(shafts));
  const rising = draft.shed === "rising";
  return new Grid(picks, ends, (p, e) => {
    const moved = cycle(lifts, p);
    const isMoved = cycle(draft.threading, e).some((shaft) => moved.has(shaft));
    return isMoved === rising;
  });
}

/** Which way the structure tiles: whether the last thread sits next to the first of a new repeat. */
export interface Tiling {
  readonly acrossEnds: boolean;
  readonly acrossPicks: boolean;
}

export const TILED: Tiling = { acrossEnds: true, acrossPicks: true };

/**
 * The part of the cloth that the checks look at, and how it tiles.
 *
 * A draft is a repeat unless the weaver asked for a cloth no bigger than one,
 * in which case there is no next repeat for its edge to meet.
 */
export function structureOf(draft: Draft): { grid: Grid; tiling: Tiling } {
  const endRepeat = draft.threading.length;
  const picksInRepeat = pickRepeat(draft);
  const ends = draft.ends ?? Infinity;
  const picks = draft.picks ?? Infinity;
  return {
    grid: weave(draft, Math.min(picksInRepeat, picks), Math.min(endRepeat, ends)),
    tiling: { acrossEnds: ends > endRepeat, acrossPicks: picks > picksInRepeat },
  };
}
