import { cycle, pickRepeat, pieceToCheck, type Draft } from "./draft.ts";

/** The most ends, picks or steps in anything. */
export const MAX_STEPS = 100_000;

/** The highest shaft or treadle number. */
export const MAX_NUMBER = 1024;

/** The most crossings in one repeat. More than this and the checks would take minutes. */
export const MAX_CROSSINGS = 4_000_000;

/** The most shaft movements to look up in working out the lifts of one repeat. */
const MAX_MOVEMENTS = 20_000_000;

/** Says why a draft is too big to weave here, if it is. Every reader has to ask this before `weave`. */
export function whyTooBig(draft: Draft): { message: string; help?: string } | undefined {
  for (const [count, what] of [[draft.shafts, "shafts"], [draft.treadles, "treadles"]] as const) {
    if (count > MAX_NUMBER) return { message: `that needs ${format(count)} ${what}, and the most is ${format(MAX_NUMBER)}` };
  }
  // An end on several shafts takes as long to work out as several ends.
  const piece = pieceToCheck(draft);
  const ends = Math.max(piece.ends, draft.threading.length);
  const picks = Math.max(piece.picks, pickRepeat(draft));
  let crossings = 0;
  for (let e = 0; e < ends; e++) crossings += Math.max(1, cycle(draft.threading, e).length) * picks;
  if (crossings > MAX_CROSSINGS) {
    return {
      message: `one repeat has ${format(crossings)} crossings to look at, and the most is ${format(MAX_CROSSINGS)}`,
      help: "write one repeat, and set the size of the cloth with `ends` and `picks`",
    };
  }
  if (movements(draft) > MAX_MOVEMENTS) {
    return { message: "this draft presses too many treadles with too many shafts to work out" };
  }
  return undefined;
}

/** How many tied shafts have to be looked up to work out the lifts, as `liftPlan` does it. */
function movements({ lift }: Draft): number {
  if (lift.kind === "plan") return 0;
  let total = 0;
  for (const pressed of new Set(lift.treadling)) {
    for (const treadle of pressed) total += lift.tieup[treadle - 1]?.length ?? 0;
  }
  return total;
}

const format = (n: number): string => n.toLocaleString("en-US");
