import { cycle, liftPlan, pickRepeat, type Draft, type NumberSet } from "./draft.ts";
import { Grid } from "./grid.ts";

/** Works out the drawdown for a stretch of cloth. By default, one repeat of the structure. */
export function weave(draft: Draft, picks = pickRepeat(draft), ends = draft.threading.length): Grid {
  // Picks that move the same shafts share one set, since a wide tie-up on many picks would fill memory.
  const known = new Map<NumberSet, ReadonlySet<number>>();
  const lifts = liftPlan(draft).map((shafts) => {
    const set = known.get(shafts) ?? new Set(shafts);
    known.set(shafts, set);
    return set;
  });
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
 * A draft is a repeat, so one repeat stands for the whole cloth. If the weaver
 * asked for a cloth of less than two, then it is looked at as it is, since a
 * float cannot run on into a repeat that is not there.
 */
export function structureOf(draft: Draft): { grid: Grid; tiling: Tiling } {
  const across = stretch(draft.threading.length, draft.ends);
  const along = stretch(pickRepeat(draft), draft.picks);
  return {
    grid: weave(draft, along.size, across.size),
    tiling: { acrossEnds: across.tiles, acrossPicks: along.tiles },
  };
}

function stretch(repeat: number, size: number | undefined): { size: number; tiles: boolean } {
  return size === undefined || size >= repeat * 2 ? { size: repeat, tiles: true } : { size, tiles: false };
}
