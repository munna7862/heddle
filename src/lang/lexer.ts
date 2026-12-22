import type { Diagnostic, Span } from "./diagnostics.ts";

/** Words that begin a statement. They cannot be used as names. */
export const STATEMENT_WORDS = [
  "draft",
  "note",
  "shafts",
  "treadles",
  "shed",
  "colour",
  "color",
  "let",
  "threading",
  "tieup",
  "treadling",
  "liftplan",
  "warp",
  "weft",
  "ends",
  "picks",
  "maxfloat",
  "layers",
] as const;

export type StatementWord = (typeof STATEMENT_WORDS)[number];

export type Mark = "(" | ")" | "," | ":" | "=" | "*" | "+" | ".." | "/";

export type Token = { readonly span: Span } & (
  | { readonly kind: "statement"; readonly word: StatementWord }
  | { readonly kind: "name"; readonly name: string }
  | { readonly kind: "number"; readonly value: number }
  | { readonly kind: "colour"; readonly colour: string }
  | { readonly kind: "string"; readonly text: string }
  | { readonly kind: "symbol"; readonly symbol: Mark }
  | { readonly kind: "end" }
);

const PATTERNS = {
  space: /\s+|\/\/[^\r\n]*/y,
  word: /[\p{L}_][\p{L}\p{M}\p{N}_-]*/uy,
  number: /[0-9]+/y,
  colour: /#[0-9a-zA-Z]*/y,
  string: /"(?:[^"\\\r\n]|\\[^\r\n])*"/y,
  // Not strings, but plainly meant to be: single quotes and the curly quotes that word processors make.
  oddString: /['“”‘’][^'“”‘’"\r\n]*['“”‘’]/y,
  restOfLine: /[^\r\n]*/y,
  symbol: /\.\.|[(),:=*+/]/y,
};

const MAX_DIGITS = 9;

const HINTS: Record<string, string> = {
  "-": "write a run of numbers with two dots, as in 1..4",
  ".": "write a run of numbers with two dots, as in 1..4",
  "&": "join treadles or shafts with +, as in 1+3",
  "[": "group steps with round brackets, as in (1 2) * 3",
  "{": "group steps with round brackets, as in (1 2) * 3",
  ";": "statements need nothing between them",
  "'": 'put text in double quotes, as in "Rosepath"',
  "×": "write a repeat with *, as in (1 2) * 3",
  "–": "write a run of numbers with two dots, as in 1..4",
  "…": "write a run of numbers with two dots, as in 1..4",
};

/** Splits source text into tokens. The last one is always `end`. */
export function tokenize(source: string): { tokens: Token[]; diagnostics: Diagnostic[] } {
  const tokens: Token[] = [];
  const diagnostics: Diagnostic[] = [];
  // Some editors put an invisible byte order mark at the start of a file.
  let at = source.startsWith("\ufeff") ? 1 : 0;

  const match = (pattern: RegExp): string | undefined => {
    pattern.lastIndex = at;
    return pattern.exec(source)?.[0];
  };
  const report = (message: string, span: Span, help?: string): void => {
    diagnostics.push({ severity: "error", message, span, ...(help === undefined ? {} : { help }) });
  };

  while (at < source.length) {
    const space = match(PATTERNS.space);
    if (space) {
      at += space.length;
      continue;
    }
    const text =
      match(PATTERNS.word) ??
      match(PATTERNS.number) ??
      match(PATTERNS.colour) ??
      match(PATTERNS.string) ??
      match(PATTERNS.symbol);
    if (text === undefined) {
      const quoted = match(PATTERNS.oddString);
      if (quoted) {
        const span = { start: at, end: at + quoted.length };
        report("text needs straight double quotes", span, `write it as "${quoted.slice(1, -1)}"`);
        tokens.push({ kind: "string", text: quoted.slice(1, -1), span });
        at = span.end;
        continue;
      }
      const character = String.fromCodePoint(source.codePointAt(at)!);
      if (character === '"') {
        const end = at + match(PATTERNS.restOfLine)!.length;
        report("this text has no closing quote", { start: at, end }, "text has to end on the line it starts on");
        // Keep the text, so that the statement it belongs to is still understood.
        tokens.push({ kind: "string", text: source.slice(at + 1, end).trim(), span: { start: at, end } });
        at = end;
        continue;
      }
      report(`"${character}" means nothing here`, { start: at, end: at + character.length }, HINTS[character]);
      at += character.length;
      continue;
    }
    if (text === "#") {
      const comment = match(PATTERNS.restOfLine)!;
      report('"#" does not start a comment', { start: at, end: at + 1 }, "write // instead");
      at += comment.length;
      continue;
    }
    const span = { start: at, end: at + text.length };
    at = span.end;

    const first = text[0]!;
    if (first === '"') {
      tokens.push({ kind: "string", text: text.slice(1, -1).replace(/\\(.)/g, "$1"), span });
    } else if (first === "#") {
      const colour = readHex(text);
      if (!colour) {
        report(`${text} is not a colour`, span, "a colour has 3 or 6 digits from 0-9 and a-f, as in #a4472c");
      }
      // Stand in something harmless so that one bad colour does not cause a second error.
      tokens.push({ kind: "colour", colour: colour ?? "#000000", span });
    } else if (/[0-9]/.test(first)) {
      if (text.length > MAX_DIGITS) report("this number is too big", span);
      tokens.push({ kind: "number", value: text.length > MAX_DIGITS ? 1 : Number(text), span });
    } else if (/[\p{L}_]/u.test(String.fromCodePoint(text.codePointAt(0)!))) {
      tokens.push(
        isStatementWord(text) ? { kind: "statement", word: text, span } : {
              kind: "name",
              // The same letter can be stored in more than one way, and a person cannot see which.
              name: text.normalize("NFC"),
              span,
            },
      );
    } else {
      tokens.push({ kind: "symbol", symbol: text as Mark, span });
    }
  }
  tokens.push({ kind: "end", span: { start: source.length, end: source.length } });
  return { tokens, diagnostics };
}

function isStatementWord(text: string): text is StatementWord {
  return (STATEMENT_WORDS as readonly string[]).includes(text);
}

/** Turns `#abc` or `#AABBCC` into `#aabbcc`. */
export function readHex(text: string): string | undefined {
  if (/^#[0-9a-f]{6}$/i.test(text)) return text.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(text)) return text.toLowerCase().replace(/[0-9a-f]/g, "$&$&");
  return undefined;
}
