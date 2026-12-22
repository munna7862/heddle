import { clothSize, type Draft } from "../core/draft.ts";

/** How a picture is laid out. */
export interface ViewOptions {
  /** How many ends and picks to show. Left out, the whole cloth up to a sensible size. */
  readonly ends?: number;
  readonly picks?: number;
  /** Which side end 1 is on. Most printed drafts put it on the right. */
  readonly firstEnd?: "right" | "left";
  /** Whether pick 1 is at the top, as drafts are read, or at the bottom, as cloth grows on the loom. */
  readonly firstPick?: "top" | "bottom";
}

/** The most threads a picture shows in either direction. */
export const MAX_VIEW = 1000;

const USUAL_VIEW = 120;

/** What a picture shows: how many threads, and which one goes in each place from the left and from the top. */
export interface Window {
  readonly ends: number;
  readonly picks: number;
  /** The end in a column counted from the left, from 0. */
  endAt(column: number): number;
  /** The pick in a row counted from the top, from 0. */
  pickAt(row: number): number;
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
  return {
    ends,
    picks,
    endAt: options.firstEnd === "left" ? (column) => column : (column) => ends - 1 - column,
    pickAt: options.firstPick === "bottom" ? (row) => picks - 1 - row : (row) => row,
  };
}
