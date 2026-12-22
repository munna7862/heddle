import { MAX_NUMBER, MAX_STEPS } from "../core/limits.ts";
import { gcd, lcm } from "../core/math.ts";
import type { NumberSet } from "../core/draft.ts";
import { SourceError, type Span } from "./diagnostics.ts";
import { join, withSteps, type Numbers, type Step, type Value } from "./values.ts";

/** What a built-in function can ask of the compiler. */
export interface Call {
  /** The whole call, brackets and all. */
  readonly span: Span;
  /** How many values were given. */
  readonly count: number;
  /** The place a value was written. */
  spanOf(index: number): Span;
  /** A value of either kind. */
  value(index: number): Value;
  /** A value that has to be numbers. */
  numbers(index: number): Numbers;
  /** A value that has to be one plain number. */
  number(index: number): number;
  /** The parts of a ratio such as `2/2`. */
  ratio(index: number): readonly number[];
  /** Fills in a named function with each step in turn. */
  applyEach(functionIndex: number, steps: Value): Value;
  /**
   * Makes sure a result is allowed before it is built. Steps that hold many
   * numbers, such as a wide tie-up, say how many.
   */
  reserve(steps: number, numbers?: number): void;
}

export interface Builtin {
  /** How it is written, for error messages. */
  readonly usage: string;
  readonly fewest: number;
  readonly most: number;
  run(call: Call): Value;
}

export const BUILTINS: ReadonlyMap<string, Builtin> = new Map(
  Object.entries<Builtin>({
    point: builtin("point(steps)", 1, (call) => {
      const value = call.value(0);
      return withSteps(value, [...value.steps, ...[...value.steps].reverse().slice(1, -1)]);
    }),
    mirror: builtin("mirror(steps)", 1, (call) => {
      const value = call.value(0);
      return withSteps(value, [...value.steps, ...[...value.steps].reverse().slice(1)]);
    }),
    reverse: builtin("reverse(steps)", 1, (call) => {
      const value = call.value(0);
      return withSteps(value, [...value.steps].reverse());
    }),
    rotate: builtin("rotate(steps, by)", 2, (call) => {
      const value = call.value(0);
      const by = call.number(1) % value.steps.length;
      return withSteps(value, [...value.steps.slice(by), ...value.steps.slice(0, by)]);
    }),
    take: builtin("take(steps, how_many)", 2, (call) => {
      const value = call.value(0);
      const count = call.number(1);
      if (count > value.steps.length) {
        throw new SourceError(`there are only ${value.steps.length} steps to take from`, call.spanOf(1));
      }
      return withSteps(value, value.steps.slice(0, count));
    }),
    shift: builtin("shift(steps, by, size)", 3, (call) => {
      const size = call.number(2);
      return { kind: "numbers", steps: shifted(call, call.numbers(0), call.number(1), size) };
    }),
    advance: builtin("advance(steps, times, by, size)", 4, (call) => {
      const value = call.numbers(0);
      const times = call.number(1);
      const by = call.number(2);
      const size = call.number(3);
      call.reserve(value.steps.length * times, 0);
      const steps = Array.from({ length: times }, (_, i) => shifted(call, value, by * i, size)).flat();
      return { kind: "numbers", steps };
    }),
    interleave: {
      usage: "interleave(steps, steps, …)",
      fewest: 2,
      most: Infinity,
      run: (call) => {
        const values = Array.from({ length: call.count }, (_, i) => call.value(i));
        // Lengths of at most 100,000 can only pass that once here, long before a number loses precision.
        const rounds = values.reduce((soFar, value) => {
          const next = lcm(soFar, value.steps.length);
          if (next * values.length > MAX_STEPS) call.reserve(next * values.length);
          return next;
        }, 1);
        call.reserve(rounds * values.length);
        // Check that the kinds match before mixing the steps.
        join(values, values.map((_, i) => call.spanOf(i)));
        const steps: Step<never>[] = [];
        for (let round = 0; round < rounds; round++) {
          for (const value of values) steps.push(value.steps[round % value.steps.length] as Step<never>);
        }
        return withSteps(values[0]!, steps);
      },
    },
    each: builtin("each(function, steps)", 2, (call) => call.applyEach(0, call.value(1))),
    twill: builtin("twill(over/under)", 1, (call) => {
      const ratio = call.ratio(0);
      if (ratio.length % 2 !== 0) {
        throw new SourceError(
          "a twill's ratio needs an under for every over",
          call.spanOf(0),
          "for example: twill(2/2) or twill(3/1/1/3)",
        );
      }
      if (ratio.includes(0)) throw new SourceError("a twill cannot go over or under 0 threads", call.spanOf(0));
      const shafts = ratio.reduce((a, b) => a + b, 0);
      checkShafts(shafts, call.spanOf(0));
      const line = ratio.flatMap((length, i) => Array<boolean>(length).fill(i % 2 === 0));
      const over = line.flatMap((isOver, i) => (isOver ? [i] : []));
      return tieup(call, shafts, (treadle) => over.map((offset) => ((offset + treadle) % shafts) + 1));
    }),
    satin: builtin("satin(shafts, move)", 2, (call) => {
      const { shafts, move } = satinMove(call, "satin");
      return tieup(call, shafts, (treadle) => {
        const down = ((treadle * move) % shafts) + 1;
        return Array.from({ length: shafts }, (_, i) => i + 1).filter((shaft) => shaft !== down);
      });
    }),
    sateen: builtin("sateen(shafts, move)", 2, (call) => {
      const { shafts, move } = satinMove(call, "sateen");
      return tieup(call, shafts, (treadle) => [((treadle * move) % shafts) + 1]);
    }),
  }),
);

function builtin(usage: string, values: number, run: Builtin["run"]): Builtin {
  return { usage, fewest: values, most: values, run };
}

function shifted(call: Call, value: Numbers, by: number, size: number): Step<NumberSet>[] {
  checkShafts(size, call.spanOf(call.count - 1));
  call.reserve(
    value.steps.length,
    value.steps.reduce((most, step) => Math.max(most, step.value.length), 1),
  );
  return value.steps.map((step) => {
    const over = step.value.find((n) => n > size);
    if (over !== undefined) {
      throw new SourceError(
        `${over} does not fit in a size of ${size}`,
        step.span,
        "the last value is the number that the steps wrap after, usually the number of shafts",
      );
    }
    // The result points at the call: the number it came from is no longer the number it is.
    const moved = step.value.map((n) => ((n - 1 + by) % size) + 1).sort((a, b) => a - b);
    return { value: moved, span: call.span };
  });
}

function tieup(call: Call, treadles: number, shaftsFor: (treadle: number) => number[]): Value {
  call.reserve(treadles, treadles);
  const steps = Array.from({ length: treadles }, (_, treadle) => ({
    value: shaftsFor(treadle).sort((a, b) => a - b),
    span: call.span,
  }));
  return { kind: "numbers", steps };
}

function checkShafts(shafts: number, span: Span): void {
  if (shafts > MAX_NUMBER) throw new SourceError(`that needs ${shafts} shafts; the most is ${MAX_NUMBER}`, span);
}

function satinMove(call: Call, name: string): { shafts: number; move: number } {
  const shafts = call.number(0);
  const move = call.number(1);
  checkShafts(shafts, call.spanOf(0));
  const moves = satinMoves(shafts);
  if (moves.length === 0) {
    throw new SourceError(
      `there is no regular ${name} on ${shafts} shafts`,
      call.spanOf(0),
      "the smallest is on 5 shafts, and 6 has none either",
    );
  }
  if (move >= shafts) {
    throw new SourceError(`the move has to be less than the number of shafts, ${shafts}`, call.spanOf(1));
  }
  if (!moves.includes(move)) {
    const listed = moves.length <= 12 ? moves.join(", ") : `${moves.slice(0, 12).join(", ")} and more`;
    const divisor = gcd(shafts, move);
    const reason =
      divisor === 1 ? "makes a twill" : `leaves threads uncaught, since both divide by ${divisor}`;
    throw new SourceError(
      `a move of ${move} on ${shafts} shafts ${reason}`,
      call.spanOf(1),
      `moves that work on ${shafts} shafts: ${listed}`,
    );
  }
  return { shafts, move };
}

/** The moves that spread the crossings of a satin evenly, with none next to another. */
export function satinMoves(shafts: number): number[] {
  return Array.from({ length: Math.max(0, shafts - 3) }, (_, i) => i + 2).filter((move) => gcd(shafts, move) === 1);
}
