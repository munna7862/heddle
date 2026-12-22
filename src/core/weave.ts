import { cycle, liftPlan, pickRepeat, pieceToCheck, type Draft, type NumberSet, type Tiling } from "./draft.ts";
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

export const TILED: Tiling = { acrossEnds: true, acrossPicks: true };

/** The part of the cloth that the checks look at, and how it tiles. */
export function structureOf(draft: Draft): { grid: Grid; tiling: Tiling } {
  const { ends, picks, tiling } = pieceToCheck(draft);
  return { grid: weave(draft, picks, ends), tiling };
}
