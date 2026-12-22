import { clothSize, type Draft } from "../core/draft.ts";

/**
 * How a picture is laid out.
 *
 * A printed draft is read from the top down, but cloth grows from the bottom up,
 * with the first pick nearest the weaver. So a draft and its cloth are mirror
 * images, and a diagonal that leans left in one leans right in the other.
 */
export interface ViewOptions {
  /** How many ends and picks to show. Left out, the whole cloth up to a sensible size. */
  readonly ends?: number;
  readonly picks?: number;
  /** Which side end 1 is on. Most printed drafts put it on the right. */
  readonly firstEnd?: "right" | "left";
  /** Whether pick 1 is at the top, which is usual for a draft, or at the bottom, which is usual for cloth. */
  readonly firstPick?: "top" | "bottom";
}

/** The most threads a picture shows in either direction. */
export const MAX_VIEW = 1000;

const USUAL_VIEW = 120;

/** What a picture shows: how many threads, and which one goes in each place from the left and from the top. */
export interface Window {
  readonly ends: number;
  readonly picks: number;
  /** If some of a cloth whose size the weaver chose is left out, how much is shown, as in "120 of 240 ends". */
  readonly part: string;
  /** The end in a column counted from the left, from 0. */
  endAt(column: number): number;
  /** The pick in a row counted from the top, from 0. */
  pickAt(row: number): number;
}

/** The usual way to look at a cloth: as it is on the loom, and repeated to fill a fair-sized piece. */
export function clothWindow(draft: Draft, options: ViewOptions): Window {
  return windowOf(draft, { firstPick: "bottom", ...options }, 48);
}

/** Works out what to show. `fill` repeats a small cloth until it is at least that many threads across. */
export function windowOf(draft: Draft, options: ViewOptions, fill = 1): Window {
  const cloth = clothSize(draft);
  const show = (asked: number | undefined, size: number, chosen: number | undefined): number => {
    if (asked !== undefined) return Math.min(asked, MAX_VIEW);
    // A size the weaver chose is the cloth they want to see. Otherwise it is only a repeat, so show several.
    const enough = chosen === undefined ? size * Math.ceil(fill / size) : size;
    return Math.min(enough, USUAL_VIEW);
  };
  const ends = show(options.ends, cloth.ends, draft.ends);
  const picks = show(options.picks, cloth.picks, draft.picks);
  const cut = (shown: number, chosen: number | undefined, what: string): string[] =>
    chosen !== undefined && chosen > shown ? [`${shown} of ${chosen} ${what}`] : [];
  return {
    ends,
    picks,
    part: [...cut(ends, draft.ends, "ends"), ...cut(picks, draft.picks, "picks")].join(" and "),
    endAt: options.firstEnd === "left" ? (column) => column : (column) => ends - 1 - column,
    pickAt: options.firstPick === "bottom" ? (row) => picks - 1 - row : (row) => row,
  };
}
