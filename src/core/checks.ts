import type { Draft, NumberSet } from "./draft.ts";
import { findFloats, type Float } from "./floats.ts";
import type { Grid } from "./grid.ts";
import { findLayers, type Layer } from "./layers.ts";
import { nameStructure, smallestRepeat, tabbyShafts } from "./structure.ts";
import { structureOf, type Tiling } from "./weave.ts";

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
  /** The smallest repeat, which can be smaller than the draft's own. */
  readonly repeat: { readonly ends: number; readonly picks: number };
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
  const repeat = smallestRepeat(grid, tiling);
  return {
    layers,
    holdsTogether: layers.length === 1,
    longest: floats.longest,
    structure: tiling.acrossEnds && tiling.acrossPicks ? nameStructure(repeat) : undefined,
    repeat: { ends: repeat.ends, picks: repeat.picks },
    warpShare: warpShare(grid),
    tabby: tabbyShafts(draft, tiling),
    problems: [...layerProblems(layers), ...floatProblems(floats, draft.maxFloat)],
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
    if (float.length === Infinity) continue;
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
function layerProblems(layers: readonly Layer[]): Problem[] {
  if (layers.length === 1) return [];
  const problems: Problem[] = [];
  const isLoose = (layer: Layer): boolean => layer.ends.length + layer.picks.length === 1;
  const looseEnds = layers.filter(isLoose).flatMap((layer) => layer.ends);
  const loosePicks = layers.filter(isLoose).flatMap((layer) => layer.picks);
  const cloths = layers.filter((layer) => !isLoose(layer));

  if (looseEnds.length > 0) {
    problems.push({
      kind: "loose",
      message: `${threads("end", looseEnds)} ${are(looseEnds)} never caught by the weft`,
      help: "each end has to go over some picks and under others",
    });
  }
  if (loosePicks.length > 0) {
    problems.push({
      kind: "loose",
      message: `${threads("pick", loosePicks)} ${are(loosePicks)} never caught by the warp`,
      help: "each pick has to go over some ends and under others",
    });
  }
  if (cloths.length > 1) {
    const parts = cloths.map(
      (layer, i) => `${i === 0 ? "top" : i === cloths.length - 1 ? "bottom" : "middle"}: ${threads("end", layer.ends)} with ${threads("pick", layer.picks)}`,
    );
    problems.push({
      kind: "layers",
      message: `the cloth comes off the loom as ${cloths.length} separate layers (${parts.join("; ")})`,
      help: "fine if you want double cloth; otherwise let a thread of one layer cross into the other",
    });
  }
  return problems;
}

function floatProblems({ longest, tooLong }: FloatSurvey, limit: number | undefined): Problem[] {
  if (limit === undefined) return [];
  const found: [number, Float | undefined][] = [
    [tooLong.end, longerOf(longest.endFace, longest.endBack)],
    [tooLong.pick, longerOf(longest.pickFace, longest.pickBack)],
  ];
  return found.flatMap(([count, worst]) => {
    if (count === 0 || !worst) return [];
    const kind = worst.thread === "end" ? "warp" : "weft";
    const amount = count === 1 ? `one ${kind} float is` : `${count} ${kind} floats are`;
    return [
      {
        kind: "float" as const,
        message: `${amount} longer than ${limit}; the longest is ${describeFloat(worst)}`,
        help: "a long float snags; change the tie-up, or add plain weave picks between pattern picks",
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
