import { SourceError, type Diagnostic, type Span } from "./diagnostics.ts";
import { STATEMENT_WORDS, tokenize, type Mark, type StatementWord, type Token } from "./lexer.ts";
import { closest, OTHER_WORDS } from "./suggest.ts";
import type { Argument, Expression, Parameter, Statement } from "./syntax.ts";

/** Brackets inside brackets, or repeats of repeats, beyond this would overflow the call stack. */
const MAX_DEPTH = 100;

/** What has to follow a word for it to start a statement, when looking for a place to carry on. */
const FOLLOWED_BY: Record<StatementWord, Token["kind"] | ":"> = {
  draft: "string",
  note: "string",
  shafts: "number",
  treadles: "number",
  ends: "number",
  picks: "number",
  maxfloat: "number",
  layers: "number",
  shed: "name",
  colour: "name",
  color: "name",
  let: "name",
  threading: ":",
  tieup: ":",
  treadling: ":",
  liftplan: ":",
  warp: ":",
  weft: ":",
};

/**
 * Reads source text into statements.
 *
 * A mistake costs only the statement it is in: the parser skips to the next word
 * that starts a statement and carries on, so one run reports every mistake.
 */
export function parse(source: string): { statements: Statement[]; diagnostics: Diagnostic[] } {
  const { tokens, diagnostics } = tokenize(source);
  const parser = new Parser(tokens);
  const statements: Statement[] = [];
  while (!parser.atEnd) {
    try {
      statements.push(parser.statement());
    } catch (error) {
      if (!(error instanceof SourceError)) throw error;
      diagnostics.push(error.diagnostic);
      const { broken } = parser;
      if (broken) statements.push({ kind: "broken", ...broken });
      parser.skipToStatement();
    }
  }
  diagnostics.sort((a, b) => (a.span?.start ?? 0) - (b.span?.start ?? 0));
  return { statements, diagnostics };
}

class Parser {
  readonly #tokens: readonly Token[];
  #at = 0;
  /** Where to start looking for the next statement if this one cannot be read. */
  #resumeAt = 0;
  /** The name that the statement being read defines, if it does. */
  broken: Parameter | undefined;
  #depth = 0;

  constructor(tokens: readonly Token[]) {
    this.#tokens = tokens;
  }

  get atEnd(): boolean {
    return this.#peek().kind === "end";
  }

  statement(): Statement {
    this.#resumeAt = this.#at + 1;
    this.#depth = 0;
    this.broken = undefined;
    const token = this.#take();
    if (token.kind !== "statement") throw this.#notAStatement(token);
    const { span, word } = token;
    switch (word) {
      case "draft":
      case "note":
        return { kind: "text", word, text: this.#text(word), span };
      case "shafts":
      case "treadles":
      case "ends":
      case "picks":
      case "maxfloat":
      case "layers": {
        const number = this.#take();
        if (number.kind !== "number") {
          throw new SourceError(`\`${word}\` needs a number`, span, `for example: ${word} 8`);
        }
        this.#nothingMore(word);
        return { kind: "number", word, value: number.value, valueSpan: number.span, span };
      }
      case "shed": {
        const side = this.#take();
        if (side.kind !== "name" || (side.name !== "rising" && side.name !== "sinking")) {
          throw new SourceError("`shed` is either `rising` or `sinking`", side.span);
        }
        this.#nothingMore(word);
        return { kind: "shed", shed: side.name, span };
      }
      case "colour":
      case "color": {
        const { name, span: nameSpan } = this.#definedName(word);
        this.#expect("=", `\`${name}\``, `for example: ${word} ${name} = #a4472c`);
        this.#resumeAt = this.#at;
        const value = this.#take();
        if (value.kind !== "colour") {
          throw new SourceError(`\`${name}\` needs a colour`, value.span, `for example: ${word} ${name} = #a4472c`);
        }
        this.#nothingMore(word);
        return { kind: "colour", name, colour: value.colour, span: nameSpan };
      }
      case "let": {
        const { name, span: nameSpan } = this.#definedName(word);
        const parameters = this.#isSymbol("(") ? this.#parameters() : undefined;
        this.#expect("=", `\`${name}\``, `for example: let ${name} = 1 2 3 4`);
        this.#resumeAt = this.#at;
        const body = this.#sequence(`\`let ${name}\``, nameSpan);
        return { kind: "let", name, body, span: nameSpan, ...(parameters ? { parameters } : {}) };
      }
      case "threading":
      case "tieup":
      case "treadling":
      case "liftplan":
      case "warp":
      case "weft":
        this.#expect(":", `\`${word}\``, `for example: ${word}: ${word === "warp" || word === "weft" ? "indigo" : "1 2 3 4"}`);
        return { kind: "sequence", word, body: this.#sequence(`\`${word}\``, span), span };
    }
  }

  /** Moves past a statement that could not be read, to the start of the next one. */
  skipToStatement(): void {
    this.#at = this.#resumeAt;
    while (!this.atEnd && !this.#carriesOn()) this.#at++;
  }

  // Statements

  #notAStatement(token: Token): SourceError {
    if (token.kind === "name") {
      const guess = OTHER_WORDS.get(token.name.toLowerCase()) ?? closest(token.name, STATEMENT_WORDS);
      if (this.#isSymbol("=")) {
        return new SourceError(
          `\`${token.name}\` is not a statement`,
          token.span,
          `to name a sequence, write: let ${token.name} = …`,
        );
      }
      return new SourceError(
        `\`${token.name}\` is not a statement`,
        token.span,
        guess ? `did you mean \`${guess}\`?` : `statements start with one of: ${STATEMENT_WORDS.join(", ")}`,
      );
    }
    if (token.kind === "symbol" && token.symbol === ")") {
      return new SourceError("this bracket closes nothing", token.span);
    }
    return new SourceError(
      "a statement has to start here",
      token.span,
      `statements start with one of: ${STATEMENT_WORDS.join(", ")}`,
    );
  }

  #text(word: StatementWord): string {
    const token = this.#take();
    if (token.kind !== "string") {
      throw new SourceError(`\`${word}\` needs text in double quotes`, token.span, `for example: ${word} "Rosepath"`);
    }
    this.#nothingMore(word);
    return token.text;
  }

  /** Statements of a fixed length say so when something follows them. */
  #nothingMore(word: StatementWord): void {
    const next = this.#peek();
    if (this.atEnd || this.#startsStatement() || this.#isSymbol(")")) return;
    throw new SourceError(`\`${word}\` takes only one value`, next.span);
  }

  #definedName(word: string): Parameter {
    this.broken = this.#newName(word);
    return this.broken;
  }

  #newName(word: string): Parameter {
    const token = this.#take();
    if (token.kind === "statement") {
      throw new SourceError(`\`${token.word}\` is a reserved word and cannot be a name`, token.span);
    }
    if (token.kind !== "name") throw new SourceError(`\`${word}\` needs a name`, token.span);
    return { name: token.name, span: token.span };
  }

  #parameters(): Parameter[] {
    this.#take();
    const parameters: Parameter[] = [];
    do {
      const parameter = this.#newName("let");
      if (parameters.some((other) => other.name === parameter.name)) {
        throw new SourceError(`\`${parameter.name}\` is used twice`, parameter.span);
      }
      parameters.push(parameter);
    } while (this.#takeIf(","));
    if (!this.#takeIf(")")) {
      throw new SourceError("this list of names needs a closing bracket", this.#peek().span);
    }
    return parameters;
  }

  // Expressions, from the loosest binding to the tightest

  /** Reads steps up to whatever cannot be one. `owner` is what an empty sequence is blamed on. */
  #sequence(where: string, owner: Span): Expression {
    const parts: Expression[] = [];
    while (this.#startsStep()) parts.push(this.#repeat());
    const next = this.#peek();
    this.#checkAfterSequence(next, parts.length > 0);
    if (parts.length === 0) throw new SourceError(`${where} needs at least one step`, owner);
    if (parts.length === 1) return parts[0]!;
    return { kind: "sequence", parts, span: { start: parts[0]!.span.start, end: parts.at(-1)!.span.end } };
  }

  /** Catches the common slips that end a sequence early. */
  #checkAfterSequence(next: Token, hasSteps: boolean): void {
    if (next.kind === "string") throw new SourceError("text does not belong in a sequence", next.span);
    if (next.kind !== "symbol") return;
    if (next.symbol === "," && this.#depth === 0) {
      throw new SourceError("steps are separated by spaces, not commas", next.span);
    }
    if (next.symbol === ".." && hasSteps) {
      throw new SourceError("a run has one start and one end", next.span, "for example: 1..4");
    }
    if (next.symbol === "/") {
      throw new SourceError("`/` is only used for a twill's ratio", next.span, "for example: twill(2/2)");
    }
    if (next.symbol === "*" || next.symbol === "+" || next.symbol === "..") {
      throw new SourceError(`\`${next.symbol}\` needs a step before it`, next.span);
    }
    if (next.symbol === ":" || next.symbol === "=") {
      throw new SourceError(`\`${next.symbol}\` does not belong in a sequence`, next.span);
    }
    if (next.symbol === ")" && this.#depth === 0) throw new SourceError("this bracket closes nothing", next.span);
  }

  #repeat(): Expression {
    let body = this.#together();
    for (let depth = 1; this.#isSymbol("*"); depth++) {
      const star = this.#take();
      if (depth > MAX_DEPTH) throw new SourceError("there are too many repeats of repeats here", star.span);
      const times = this.#operand();
      if (!times) {
        throw new SourceError("`*` needs a number of times after it", star.span, "for example: (1 2) * 3");
      }
      body = { kind: "repeat", body, times, span: { start: body.span.start, end: times.span.end } };
    }
    return body;
  }

  #together(): Expression {
    const parts = [this.#range()];
    while (this.#isSymbol("+")) {
      const plus = this.#take();
      if (!this.#startsStep()) throw new SourceError("`+` needs a step after it", plus.span, "for example: 1+3");
      parts.push(this.#range());
    }
    if (parts.length === 1) return parts[0]!;
    return { kind: "together", parts, span: { start: parts[0]!.span.start, end: parts.at(-1)!.span.end } };
  }

  #range(): Expression {
    const from = this.#single();
    if (!this.#isSymbol("..")) return from;
    const dots = this.#take();
    const to = this.#operand();
    if (!to || !["number", "name", "call"].includes(from.kind)) {
      throw new SourceError("`..` needs a number on each side", dots.span, "for example: 1..4");
    }
    return { kind: "range", from, to, span: { start: from.span.start, end: to.span.end } };
  }

  /** A number, or a name or function that stands for one. */
  #operand(): Expression | undefined {
    const { kind } = this.#peek();
    return kind === "number" || kind === "name" ? this.#single() : undefined;
  }

  #single(): Expression {
    const token = this.#take();
    if (token.kind === "number") return { kind: "number", value: token.value, span: token.span };
    if (token.kind === "colour") return { kind: "colour", colour: token.colour, span: token.span };
    if (token.kind === "name") {
      const next = this.#peek();
      // Only a bracket that touches the name makes it a function: `A (1 2)` is two things side by side.
      if (this.#isSymbol("(") && next.span.start === token.span.end) return this.#call(token.name, token.span);
      return { kind: "name", name: token.name, span: token.span };
    }
    // `#startsStep` has already made sure that nothing else can be here but a bracket.
    return this.#nested(token.span, () => {
      const body = this.#sequence("a pair of brackets", token.span);
      const close = this.#closing(token.span);
      return { ...body, span: { start: token.span.start, end: close.end } };
    });
  }

  #call(name: string, nameSpan: Span): Expression {
    const open = this.#take().span;
    return this.#nested(open, () => {
      const values: Argument[] = [];
      do values.push(this.#argument(name));
      while (this.#takeIf(","));
      const close = this.#closing(open);
      return { kind: "call", name, nameSpan, values, span: { start: nameSpan.start, end: close.end } };
    });
  }

  #argument(name: string): Argument {
    const first = this.#peek();
    const slash = this.#tokens[this.#at + 1];
    if (slash?.kind !== "symbol" || slash.symbol !== "/") return this.#sequence(`\`${name}\``, first.span);
    const parts: Expression[] = [];
    do {
      const part = this.#operand();
      if (!part) throw new SourceError("a ratio is made of numbers", this.#peek().span, "for example: 2/2");
      parts.push(part);
    } while (this.#takeIf("/"));
    return { kind: "ratio", parts, span: { start: first.span.start, end: parts.at(-1)!.span.end } };
  }

  #nested(open: Span, read: () => Expression): Expression {
    if (++this.#depth > MAX_DEPTH) throw new SourceError("there are too many brackets inside brackets here", open);
    const result = read();
    this.#depth--;
    return result;
  }

  #closing(open: Span): Span {
    const token = this.#peek();
    if (this.#takeIf(")")) return token.span;
    if (token.kind === "symbol" && token.symbol === ",") {
      throw new SourceError("steps are separated by spaces, not commas", token.span);
    }
    throw new SourceError("this bracket is never closed", open);
  }

  // Tokens

  #peek(): Token {
    return this.#tokens[this.#at]!;
  }

  #take(): Token {
    const token = this.#peek();
    if (token.kind !== "end") this.#at++;
    return token;
  }

  #isSymbol(symbol: Mark): boolean {
    const token = this.#peek();
    return token.kind === "symbol" && token.symbol === symbol;
  }

  #takeIf(symbol: Mark): boolean {
    if (!this.#isSymbol(symbol)) return false;
    this.#at++;
    return true;
  }

  #expect(symbol: Mark, after: string, help: string): void {
    if (this.#takeIf(symbol)) return;
    throw new SourceError(`${after} needs \`${symbol}\` after it`, this.#peek().span, help);
  }

  /** Whether a statement starts here. A name before `:` or `=` counts, since it is a misspelt one. */
  #startsStatement(): boolean {
    const token = this.#peek();
    if (token.kind === "statement") return true;
    const next = this.#tokens[this.#at + 1];
    return token.kind === "name" && next?.kind === "symbol" && (next.symbol === ":" || next.symbol === "=");
  }

  /**
   * Whether this is a good place to carry on after a mistake. This is stricter
   * than `#startsStatement`: a reserved word may be part of the mistake, such as
   * a bad name for a blank, so it also has to be followed by the right thing.
   */
  #carriesOn(): boolean {
    const token = this.#peek();
    if (token.kind !== "statement") return this.#startsStatement();
    const next = this.#tokens[this.#at + 1]!;
    const wanted = FOLLOWED_BY[token.word];
    return next.kind === wanted || (next.kind === "symbol" && next.symbol === wanted);
  }

  #startsStep(): boolean {
    const token = this.#peek();
    if (token.kind === "number" || token.kind === "colour") return true;
    if (token.kind === "name") return !this.#startsStatement();
    return token.kind === "symbol" && token.symbol === "(";
  }
}
