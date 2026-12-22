import type { Colour, NumberSet } from "../core/draft.ts";
import { SourceError, type Span } from "./diagnostics.ts";

/** One step of a sequence, with the place in the source it was written. */
export interface Step<T> {
  readonly value: T;
  readonly span: Span;
}

export interface Numbers {
  readonly kind: "numbers";
  readonly steps: readonly Step<NumberSet>[];
}

export interface Colours {
  readonly kind: "colours";
  readonly steps: readonly Step<Colour>[];
}

/** What an expression works out to. There is always at least one step. */
export type Value = Numbers | Colours;

/** The most steps a sequence may have. */
export const MAX_STEPS = 100_000;

/** The highest shaft or treadle number. */
export const MAX_NUMBER = 1024;

/**
 * The most steps and numbers one file may produce in all, counting those that are
 * made and then thrown away. Without this, short definitions that call each other could
 * keep a computer busy for years while never holding a long sequence.
 */
export const MAX_WORK = 5_000_000;

/** Puts sequences end to end, making sure they are of one kind. */
export function join(values: readonly Value[], spans: readonly Span[]): Value {
  const first = values[0]!;
  const odd = values.findIndex((value) => value.kind !== first.kind);
  if (odd !== -1) {
    throw new SourceError(
      `this is made of ${values[odd]!.kind}, but the steps before it are ${first.kind}`,
      spans[odd]!,
      "a sequence holds either numbers or colours",
    );
  }
  return withSteps(first, values.flatMap((value) => value.steps as Step<never>[]));
}

/** The same kind of value with different steps. The steps must come from a value of that kind. */
export function withSteps(like: Value, steps: readonly Step<NumberSet | Colour>[]): Value {
  return { kind: like.kind, steps } as Value;
}

export function describeSteps(count: number): string {
  return count === 1 ? "1 step" : `${count.toLocaleString("en-US")} steps`;
}
