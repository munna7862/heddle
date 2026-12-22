import { pickRepeat, type Draft, type NumberSet, type Tiling } from "./draft.ts";
import { findFloats, type Float } from "./floats.ts";
import type { Grid } from "./grid.ts";
import { lcm } from "./math.ts";
import { wholeRepeat } from "./repeat.ts";
import { findLayers, type Layer } from "./layers.ts";
import { nameStructure, smallestRepeat, tabbyShafts } from "./structure.ts";
import { structureOf, TILED, weave } from "./weave.ts";

/** Something about the cloth that will disappoint the weaver. */
export interface Problem {
  readonly kind: "layers" | "loose" | "float";
  readonly message: string;
  readonly help: string;
}

/** The longest float on each side in each direction, leaving out threads that are never caught. */
export interface LongestFloats {
  readonly endFace?: Float;
  readonly endBack?: Float;
  readonly pickFace?: Float;
  readonly pickBack?: Float;
}

export interface Report {
  /** The cloth's layers from the top down. One means it holds together. */
  readonly layers: readonly Layer[];
  readonly holdsTogether: boolean;
  readonly longest: LongestFloats;
  /** The everyday name of the structure, if it has one. */
  readonly structure: string | undefined;
  /** The smallest repeat of the weave, which can be smaller than the draft's own. */
  readonly repeat: { readonly ends: number; readonly picks: number };
  /** The same with the colours, which can take longer to come round. */
  readonly patternRepeat: { readonly ends: number; readonly picks: number };
  /** The share of the face that is warp, from 0 to 1. */
  readonly warpShare: number;
  /** The two sets of shafts that weave plain weave, if this threading allows it. */
  readonly tabby: readonly [NumberSet, NumberSet] | undefined;
  readonly problems: readonly Problem[];
}

/** Looks a draft over for anything the weaver would want to know before weaving it. */
export function check(draft: Draft): Report {
  const { grid, tiling } = structureOf(draft);
  const layers = findLayers(grid);
  const floats = surveyFloats(grid, tiling, draft.maxFloat ?? Infinity);
  // What the draft repeats does not depend on how much of it the weaver asked for.
  const endRepeat = draft.threading.length;
  const picksInRepeat = pickRepeat(draft);
  const isOneRepeat = grid.ends === endRepeat && grid.picks === picksInRepeat;
  const repeat = smallestRepeat(isOneRepeat ? grid : weave(draft), TILED);
  const hasWholeRepeat = (draft.ends ?? Infinity) >= endRepeat && (draft.picks ?? Infinity) >= picksInRepeat;
  return {
    layers,
    holdsTogether: layers.length === 1,
    longest: floats.longest,
    structure: hasWholeRepeat ? nameStructure(repeat) : undefined,
    repeat: { ends: repeat.ends, picks: repeat.picks },
    patternRepeat: {
      ends: lcm(repeat.ends, wholeRepeat(draft.warp)),
      picks: lcm(repeat.picks, wholeRepeat(draft.weft)),
    },
    warpShare: warpShare(grid),
    tabby: tabbyShafts(draft),
    problems: [...layerProblems(layers, grid, draft.layers ?? 1), ...floatProblems(floats, draft, grid)],
  };
}

interface FloatSurvey {
  longest: { endFace?: Float; endBack?: Float; pickFace?: Float; pickBack?: Float };
  /** How many floats are over the limit. */
  tooLong: { end: number; pick: number };
}

/**
 * Goes over the floats once without keeping them, since a wide cloth has millions.
 * Threads that are never caught are left out: they are a problem of their own.
 */
function surveyFloats(grid: Grid, tiling: Tiling, limit: number): FloatSurvey {
  const survey: FloatSurvey = { longest: {}, tooLong: { end: 0, pick: 0 } };
  for (const float of findFloats(grid, tiling)) {
    if (float.length >= (float.thread === "end" ? grid.picks : grid.ends)) continue;
    const place = `${float.thread}${float.side === "face" ? "Face" : "Back"}` as const;
    if (float.length > (survey.longest[place]?.length ?? 0)) survey.longest[place] = float;
    if (float.length > limit) survey.tooLong[float.thread]++;
  }
  return survey;
}

function warpShare(grid: Grid): number {
  let up = 0;
  for (let p = 0; p < grid.picks; p++) for (let e = 0; e < grid.ends; e++) if (grid.warpUp(p, e)) up++;
  return up / (grid.picks * grid.ends);
}

/**
 * A layer of one thread is a loose thread, and is better described that way than
 * as a cloth of its own.
 */
function layerProblems(layers: readonly Layer[], grid: Grid, expected: number): Problem[] {
  const problems: Problem[] = [];
  const isLoose = (layer: Layer): boolean => layer.ends.length + layer.picks.length === 1;
  const cloths = layers.filter((layer) => !isLoose(layer));

  for (const kind of ["end", "pick"] as const) {
    const loose = layers.filter(isLoose).flatMap((layer) => (kind === "end" ? layer.ends : layer.picks));
    const key = (thread: number): string => (kind === "end" ? grid.columnKey(thread - 1) : grid.rowKey(thread - 1));
    const isCaught = (thread: number): boolean => key(thread).includes("#") && key(thread).includes(".");
    const other = kind === "end" ? "weft" : "warp";
    const uncaught = loose.filter((thread) => !isCaught(thread)).sort((a, b) => a - b);
    const between = loose.filter(isCaught).sort((a, b) => a - b);
    if (uncaught.length > 0) {
      problems.push({
        kind: "loose",
        message: `${threads(kind, uncaught)} ${are(uncaught)} never caught by the ${other}`,
        help: `each ${kind} has to go over some ${kind === "end" ? "picks" : "ends"} and under others`,
      });
    }
    if (between.length > 0) {
      problems.push({
        kind: "loose",
        message: `${threads(kind, between)} ${are(between)} not woven in, and can be pulled out`,
        help: `it only lies between other threads, over some and under the rest; let one of them cross it the other way`,
      });
    }
  }
  if (cloths.length === expected) return problems;
  if (cloths.length <= 1) {
    if (expected > 1 && cloths.length === 1) {
      problems.push({
        kind: "layers",
        message: `the draft asks for ${expected} separate layers, but they are joined into one cloth`,
        help: "look for a pick that catches ends of another layer, or remove `layers` if one cloth is what you want",
      });
    }
  } else {
    const parts = cloths.map(
      (layer, i) => `${i === 0 ? "top" : i === cloths.length - 1 ? "bottom" : "middle"}: ${threads("end", layer.ends)} with ${threads("pick", layer.picks)}`,
    );
    problems.push({
      kind: "layers",
      message: `the cloth comes off the loom as ${cloths.length} separate layers (${parts.join("; ")})`,
      help: expected === 1
          ? `if you mean to weave ${cloths.length} cloths at once, say so with \`layers ${cloths.length}\`; otherwise let a thread of one cross into the other`
          : `the draft asks for ${expected}`,
    });
  }
  return problems;
}

function floatProblems({ longest, tooLong }: FloatSurvey, draft: Draft, grid: Grid): Problem[] {
  const limit = draft.maxFloat;
  if (limit === undefined) return [];
  const found: [number, Float | undefined][] = [
    [tooLong.end, longerOf(longest.endFace, longest.endBack)],
    [tooLong.pick, longerOf(longest.pickFace, longest.pickBack)],
  ];
  return found.flatMap(([count, worst]) => {
    if (count === 0 || !worst) return [];
    const kind = worst.thread === "end" ? "warp" : "weft";
    // A float over the edge of the repeat is not there if the weaver meant the repeat to be the whole cloth.
    const [size, across] = worst.thread === "end" ? ([grid.picks, "picks"] as const) : ([grid.ends, "ends"] as const);
    const isOverEdge = draft[across] === undefined && worst.start + worst.length - 1 > size;
    const amount = count === 1 ? `one ${kind} float is` : `${count} ${kind} floats are`;
    return [
      {
        kind: "float" as const,
        message: `${amount} longer than ${limit}; the longest is ${describeFloat(worst)}`,
        help: isOverEdge
          ? `it runs from one repeat into the next; if ${size} ${across} is the whole cloth, add \`${across} ${size}\``
          : "a long float snags; change the tie-up, or add plain weave picks between pattern picks",
      },
    ];
  });
}

function longerOf(a: Float | undefined, b: Float | undefined): Float | undefined {
  return (b?.length ?? 0) > (a?.length ?? 0) ? b : a;
}

/** A float in words, such as "end 3 over 5 picks from pick 2, on the face". */
export function describeFloat(float: Float): string {
  const other = float.thread === "end" ? "pick" : "end";
  const crossed = `${float.length} ${other}${float.length === 1 ? "" : "s"}`;
  return `${float.thread} ${float.number} across ${crossed} from ${other} ${float.start}, on the ${float.side}`;
}

const are = (numbers: readonly number[]): string => (numbers.length === 1 ? "is" : "are");

/** Names some threads briefly, such as "ends 1, 3, 5 and 9 more". */
function threads(kind: "end" | "pick", numbers: readonly number[]): string {
  const SHOWN = 8;
  if (numbers.length === 1) return `${kind} ${numbers[0]}`;
  if (numbers.length <= SHOWN) return `${kind}s ${numbers.slice(0, -1).join(", ")} and ${numbers.at(-1)}`;
  return `${kind}s ${numbers.slice(0, SHOWN).join(", ")} and ${numbers.length - SHOWN} more`;
}

/** What became of the cloth as a whole, in a few words. */
export function describeCloth(report: Report, draft: Draft): string {
  if (report.holdsTogether) return "holds together";
  if (draft.layers !== undefined && !report.problems.some(({ kind }) => kind !== "float")) {
    return `${draft.layers} separate layers, as asked`;
  }
  return "does not hold together";
}

/** The repeat of the weave, and that of the whole pattern if the colours make it bigger. */
export function repeats({ repeat, patternRepeat }: Report): [string, { ends: number; picks: number }][] {
  const isSame = repeat.ends === patternRepeat.ends && repeat.picks === patternRepeat.picks;
  return isSame ? [["Repeat", repeat]] : [["Weave repeat", repeat], ["With colours", patternRepeat]];
}

/** Which shafts weave plain weave, in a few words. */
export function describeTabby(tabby: Report["tabby"]): string {
  if (!tabby) return "not on this threading";
  const MOST = 16;
  const name = (shafts: NumberSet): string =>
    shafts.length > MOST ? `${shafts.slice(0, MOST).join("+")} and ${shafts.length - MOST} more` : shafts.join("+");
  return `shafts ${name(tabby[0])} against ${name(tabby[1])}`;
}
