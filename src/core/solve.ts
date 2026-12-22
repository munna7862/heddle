import { DEFAULT_WARP, DEFAULT_WEFT, liftPlan, numberSet, type Draft, type NumberSet } from "./draft.ts";
import type { Grid } from "./grid.ts";

/**
 * Finds the draft that weaves a drawdown on the fewest shafts, with each end on
 * one shaft and one treadle pressed for each pick.
 *
 * Ends that behave the same can share a shaft and ends that differ anywhere
 * cannot, so the shafts are exactly the different columns. In the same way, the
 * treadles are exactly the different rows. Both are numbered in the order they
 * first appear, which gives straight threadings where there is a choice.
 */
export function draftFromGrid(grid: Grid): Draft {
  const threading = numberDistinct(Array.from({ length: grid.ends }, (_, e) => grid.columnKey(e)));
  const treadling = numberDistinct(Array.from({ length: grid.picks }, (_, p) => grid.rowKey(p)));
  const firstEndOn = threading.firsts;
  const tieup = treadling.firsts.map((pick) =>
    firstEndOn.flatMap((end, shaft) => (grid.warpUp(pick, end) ? [shaft + 1] : [])),
  );
  return {
    title: "",
    notes: [],
    shafts: threading.firsts.length,
    treadles: tieup.length,
    shed: "rising",
    threading: threading.numbers.map((shaft) => [shaft]),
    lift: { kind: "treadles", tieup, treadling: treadling.numbers.map((treadle) => [treadle]) },
    warp: [DEFAULT_WARP],
    weft: [DEFAULT_WEFT],
  };
}

/** Gives each different key a number from 1, in order of first appearance. */
function numberDistinct(keys: readonly string[]): { numbers: number[]; firsts: number[] } {
  const known = new Map<string, number>();
  const firsts: number[] = [];
  const numbers = keys.map((key, index) => {
    const number = known.get(key) ?? known.size + 1;
    if (!known.has(key)) firsts.push(index);
    known.set(key, number);
    return number;
  });
  return { numbers, firsts };
}

export interface Reduction {
  /**
   * The draft pressing at most two treadles at a time. Only if the original
   * pressed three or more can this need more treadles than it did.
   */
  readonly draft: Draft;
  /** Whether it is certain that no fewer treadles would do, pressing at most two. */
  readonly proven: boolean;
}

/** How many pairs of treadles to look at before settling for the best so far. A second or two of work. */
const SEARCH_LIMIT = 10_000_000;

/** More candidate treadles than this and the search would not get anywhere. */
const MAX_BRICKS = 400;

/**
 * Rewrites a draft to use the fewest treadles, pressing up to two at a time.
 *
 * A treadle can always be widened to every shaft shared by all the lifts that
 * use it without spoiling any of them. So it is enough to consider treadles that
 * are intersections of the lifts, which leaves a small set of candidates. This
 * step is credited to Tekla Lewin; the candidates are called bricks, as in Tim
 * McLarnan's treadle reducer.
 */
export function reduceTreadles(draft: Draft, searchLimit = SEARCH_LIMIT): Reduction {
  const lifts = liftPlan(draft);
  const distinct = new Map(lifts.filter((lift) => lift.length > 0).map((lift) => [lift.join(" "), lift]));
  const targets = [...distinct.values()];
  const { bricks, complete } = findBricks(targets);
  // A draft that already presses two at most is an answer too, and the search has to beat it.
  const original = withoutIdleTreadles(draft);
  const toBeat = original && original.treadles < targets.length ? original : undefined;
  const search = searchBricks(targets, bricks, toBeat?.treadles ?? targets.length, searchLimit);
  const proven = complete && search.proven;
  if (!search.presses && toBeat) return { draft: toBeat, proven };
  // One treadle for each lift always works.
  const presses = search.presses ?? targets.map((_, i) => [i]);

  // Number the treadles in the order the treadling first needs them.
  const numbers = new Map<number, number>();
  const pressesFor = new Map(targets.map((target, i) => [target.join(" "), presses[i]!]));
  const treadling = lifts.map((lift) => {
    const pressed = pressesFor.get(lift.join(" ")) ?? [];
    for (const brick of pressed) if (!numbers.has(brick)) numbers.set(brick, numbers.size + 1);
    return numberSet(pressed.map((brick) => numbers.get(brick)!));
  });
  const tieup = [...numbers.keys()].map((brick) => bricks[brick]!);
  return {
    // A cloth where nothing ever lifts still needs one treadle to be a draft at all.
    draft: { ...draft, treadles: Math.max(1, tieup.length), lift: { kind: "treadles", tieup: tieup.length > 0 ? tieup : [[]], treadling } },
    proven,
  };
}

/** The draft without the treadles it never presses, or nothing if it is a lift plan or presses three at once. */
function withoutIdleTreadles(draft: Draft): Draft | undefined {
  const { lift } = draft;
  if (lift.kind === "plan" || lift.treadling.some((pressed) => pressed.length > 2)) return undefined;
  const used = numberSet(lift.treadling.flat());
  if (used.length === 0) return undefined;
  const numbers = new Map(used.map((treadle, i) => [treadle, i + 1]));
  const treadling = lift.treadling.map((pressed) => pressed.map((treadle) => numbers.get(treadle)!));
  return { ...draft, treadles: used.length, lift: { kind: "treadles", tieup: used.map((treadle) => lift.tieup[treadle - 1]!), treadling } };
}

/** Every intersection of one or more lifts. The lifts themselves come first. */
function findBricks(targets: readonly NumberSet[]): { bricks: NumberSet[]; complete: boolean } {
  const known = new Set(targets.map((target) => target.join(" ")));
  const bricks = [...targets];
  if (bricks.length >= MAX_BRICKS) return { bricks, complete: false };
  for (let i = 0; i < bricks.length; i++) {
    const shafts = new Set(bricks[i]);
    for (const target of targets) {
      const shared = target.filter((shaft) => shafts.has(shaft));
      const key = shared.join(" ");
      if (shared.length === 0 || known.has(key)) continue;
      if (bricks.length >= MAX_BRICKS) return { bricks, complete: false };
      known.add(key);
      bricks.push(shared);
    }
  }
  return { bricks, complete: true };
}

/** A set of shafts as the bits of one number, so that two can be joined or compared in one step. */
export function bitsOf(shafts: NumberSet): bigint {
  return shafts.reduce((bits, shaft) => bits | (1n << BigInt(shaft)), 0n);
}

/**
 * Finds the smallest set of bricks such that each target is one of them or two
 * joined. Gives no presses if there is no set smaller than `toBeat`, or none was
 * found in time.
 */
function searchBricks(
  targets: readonly NumberSet[],
  bricks: readonly NumberSet[],
  toBeat: number,
  searchLimit: number,
): { presses: readonly (readonly number[])[] | undefined; proven: boolean } {
  let best: readonly (readonly number[])[] | undefined;
  let size = toBeat;
  let looked = 0;

  /** The single bricks and pairs of bricks that make each target exactly. */
  const options: (readonly number[])[][] = [];
  const bits = bricks.map(bitsOf);
  for (const [itself] of targets.entries()) {
    const target = bits[itself]!;
    const inside = bits.flatMap((brick, i) => (i !== itself && (brick & ~target) === 0n ? [i] : []));
    looked += bits.length + (inside.length * inside.length) / 2;
    if (looked > searchLimit) return { presses: best, proven: false };
    const ways: (readonly number[])[] = [[itself]];
    for (const [i, a] of inside.entries()) {
      for (let j = i + 1; j < inside.length; j++) {
        const b = inside[j]!;
        if ((bits[a]! | bits[b]!) === target) ways.push([a, b]);
      }
    }
    options.push(ways);
  }

  const chosen = new Set<number>();
  const missing = (way: readonly number[]): number => way.filter((brick) => !chosen.has(brick)).length;
  /** Tries to finish with at most `spare` more bricks. Undefined means the search ran out of time. */
  const finish = (spare: number): boolean | undefined => {
    let hardest: (readonly number[])[] | undefined;
    let unmade = 0;
    for (const ways of options) {
      looked += ways.length;
      if (looked > searchLimit) return undefined;
      if (ways.some((way) => way.every((brick) => chosen.has(brick)))) continue;
      unmade++;
      const possible = ways.filter((way) => missing(way) <= spare);
      if (possible.length === 0) return false;
      if (!hardest || possible.length < hardest.length) hardest = possible;
    }
    if (!hardest) return true;
    // Each new brick makes at most one lift alone, one with each old brick, and one with each other new one.
    if (unmade > spare + spare * chosen.size + (spare * (spare - 1)) / 2) return false;
    hardest.sort((a, b) => missing(a) - missing(b));
    for (const way of hardest) {
      const added = way.filter((brick) => !chosen.has(brick));
      for (const brick of added) chosen.add(brick);
      const finished = finish(spare - added.length);
      if (finished !== false) return finished;
      for (const brick of added) chosen.delete(brick);
    }
    return false;
  };

  // Work down from the answer in hand, so that running out of time still leaves the best so far.
  while (size > 1) {
    chosen.clear();
    const finished = finish(size - 1);
    if (finished === undefined) return { presses: best, proven: false };
    if (!finished) break;
    best = options.map((ways) => ways.find((way) => way.every((brick) => chosen.has(brick)))!);
    size = new Set(best.flat()).size;
  }
  return { presses: best, proven: true };
}
