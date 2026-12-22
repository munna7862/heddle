import type { Span } from "./diagnostics.ts";

/** An expression that stands for a sequence of steps. */
export type Expression = { readonly span: Span } & (
  | { readonly kind: "number"; readonly value: number }
  | { readonly kind: "colour"; readonly colour: string }
  | { readonly kind: "name"; readonly name: string }
  | { readonly kind: "range"; readonly from: Expression; readonly to: Expression }
  | { readonly kind: "together"; readonly parts: readonly Expression[] }
  | { readonly kind: "repeat"; readonly body: Expression; readonly times: Expression }
  | { readonly kind: "sequence"; readonly parts: readonly Expression[] }
  | { readonly kind: "call"; readonly name: string; readonly nameSpan: Span; readonly values: readonly Argument[] }
);

/** What goes between a function's brackets: a sequence, or a twill's ratio such as `2/2`. */
export type Argument = Expression | { readonly kind: "ratio"; readonly parts: readonly Expression[]; readonly span: Span };

export type SequenceWord = "threading" | "tieup" | "treadling" | "liftplan" | "warp" | "weft";
export type NumberWord = "shafts" | "treadles" | "ends" | "picks" | "maxfloat" | "layers";

export interface Parameter {
  readonly name: string;
  readonly span: Span;
}

/** `span` is the word that starts the statement, or the name being defined. */
export type Statement = { readonly span: Span } & (
  | { readonly kind: "text"; readonly word: "draft" | "note"; readonly text: string }
  | { readonly kind: "number"; readonly word: NumberWord; readonly value: number; readonly valueSpan: Span }
  | { readonly kind: "shed"; readonly shed: "rising" | "sinking" }
  | { readonly kind: "colour"; readonly name: string; readonly colour: string }
  | { readonly kind: "let"; readonly name: string; readonly parameters?: readonly Parameter[]; readonly body: Expression }
  | { readonly kind: "sequence"; readonly word: SequenceWord; readonly body: Expression }
  /** A `let` or `colour` that could not be read. Its name is kept so that using it is not a second mistake. */
  | { readonly kind: "broken"; readonly name: string }
);
