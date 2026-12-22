import { DEFAULT_WARP, DEFAULT_WEFT, type Draft, type NumberSet } from "../core/draft.ts";
import { lcm } from "../core/math.ts";
import { BUILTINS, type Call } from "./builtins.ts";
import { YARN_COLOURS } from "./colours.ts";
import { SourceError, type Diagnostic, type Span } from "./diagnostics.ts";
import { parse } from "./parser.ts";
import { closest } from "./suggest.ts";
import type { Argument, Expression, NumberWord, Parameter, SequenceWord, Statement } from "./syntax.ts";
import {
  describeSteps,
  join,
  MAX_NUMBER,
  MAX_STEPS,
  MAX_WORK,
  withSteps,
  type Colours,
  type Numbers,
  type Step,
  type Value,
} from "./values.ts";

/** The most crossings in one repeat. More than this and the checks would take minutes. */
export const MAX_CROSSINGS = 4_000_000;

/** Expressions inside expressions, calls included, beyond this would overflow the call stack. */
const MAX_DEPTH = 1000;

export interface Compilation {
  /** The draft, if there were no errors. */
  readonly draft?: Draft;
  readonly diagnostics: readonly Diagnostic[];
}

/** Turns Heddle source into a draft, or explains why it cannot. */
export function compile(source: string): Compilation {
  const { statements, diagnostics: parsing } = parse(source);
  const compiler = new Compiler();
  for (const statement of statements) compiler.add(statement);
  const draft = compiler.finish(parsing.some((d) => d.severity === "error"));
  const diagnostics = [...parsing, ...compiler.diagnostics].sort(
    (a, b) => (a.span?.start ?? source.length + 1) - (b.span?.start ?? source.length + 1),
  );
  if (draft && !diagnostics.some((d) => d.severity === "error")) return { draft, diagnostics };
  // With part of the file misunderstood, warnings about the rest are guesses.
  return { diagnostics: diagnostics.filter((d) => d.severity === "error") };
}

interface Definition {
  readonly span: Span;
  used: boolean;
  /** What the name stands for. Left out if its definition had an error. */
  readonly value?: Value;
  readonly lambda?: { readonly parameters: readonly Parameter[]; readonly body: Expression };
}

/** The blanks of a function and what fills them. */
type Blanks = ReadonlyMap<string, Value>;

const NO_BLANKS: Blanks = new Map();

class Compiler {
  readonly diagnostics: Diagnostic[] = [];
  readonly #definitions = new Map<string, Definition>();
  readonly #numbers = new Map<NumberWord, { value: number; span: Span }>();
  /** Present but undefined when the statement was there and had an error. */
  readonly #sequences = new Map<SequenceWord, { value: Value | undefined; span: Span; bodySpan: Span }>();
  readonly #seen = new Map<string, Span>();
  readonly #notes: string[] = [];
  #title = "";
  #shed: Draft["shed"] = "rising";
  #work = 0;
  #depth = 0;

  add(statement: Statement): void {
    this.#attempt(() => this.#statement(statement));
  }

  /** Runs something and records its error, if it has one, so that the rest can carry on. */
  #attempt<T>(run: () => T): T | undefined {
    const depth = this.#depth;
    try {
      return run();
    } catch (error) {
      if (!(error instanceof SourceError)) throw error;
      if (!(error instanceof AlreadyReported)) this.diagnostics.push(error.diagnostic);
      this.#depth = depth;
      return undefined;
    }
  }

  #warn(message: string, span: Span, help?: string): void {
    this.diagnostics.push({ severity: "warning", message, span, ...(help === undefined ? {} : { help }) });
  }

  // Statements

  #statement(statement: Statement): void {
    switch (statement.kind) {
      case "text":
        if (statement.word === "note") {
          this.#notes.push(statement.text);
        } else {
          this.#once(statement.word, statement.span);
          this.#title = statement.text;
        }
        return;
      case "number": {
        const { word, value, valueSpan } = statement;
        this.#once(word, statement.span);
        const most = word === "shafts" || word === "treadles" ? MAX_NUMBER : MAX_STEPS;
        if (value < 1 || value > most) {
          throw new SourceError(`\`${word}\` can be from 1 to ${most.toLocaleString("en-US")}`, valueSpan);
        }
        this.#numbers.set(word, { value, span: valueSpan });
        return;
      }
      case "shed":
        this.#once("shed", statement.span);
        this.#shed = statement.shed;
        return;
      case "colour": {
        const { span, colour } = statement;
        this.#define(statement.name, span, { value: { kind: "colours", steps: [{ value: colour, span }] } });
        return;
      }
      case "let": {
        const { name, span, parameters, body } = statement;
        if (parameters) {
          this.#define(name, span, { lambda: { parameters, body } });
        } else {
          // Define the name even if its value has an error, so that using it is not a second one.
          const value = this.#attempt(() => this.#evaluate(body, NO_BLANKS));
          this.#define(name, span, value ? { value } : {});
        }
        return;
      }
      case "sequence": {
        this.#once(statement.word, statement.span);
        const value = this.#attempt(() => this.#evaluate(statement.body, NO_BLANKS));
        this.#sequences.set(statement.word, { value, span: statement.span, bodySpan: statement.body.span });
      }
    }
  }

  #once(word: string, span: Span): void {
    if (this.#seen.has(word)) {
      const help = word === "draft" ? "a file describes one draft" : "remove one of them";
      throw new SourceError(`\`${word}\` is given twice`, span, help);
    }
    this.#seen.set(word, span);
  }

  #define(name: string, span: Span, what: Pick<Definition, "value" | "lambda">): void {
    if (BUILTINS.has(name)) throw new SourceError(`\`${name}\` is a built-in function; choose another name`, span);
    if (this.#definitions.has(name)) throw new SourceError(`\`${name}\` is already defined`, span);
    this.#definitions.set(name, { span, used: false, ...what });
  }

  // Expressions

  #evaluate(expression: Expression, blanks: Blanks): Value {
    this.#spend(1, expression.span);
    if (++this.#depth > MAX_DEPTH) throw new SourceError("too many functions call each other here", expression.span);
    const value = this.#expand(expression, blanks);
    this.#depth--;
    return value;
  }

  #expand(expression: Expression, blanks: Blanks): Value {
    switch (expression.kind) {
      case "number": {
        const { value, span } = expression;
        if (value > MAX_NUMBER) throw new SourceError(`${value} is too high; the most is ${MAX_NUMBER}`, span);
        return { kind: "numbers", steps: [{ value: value === 0 ? [] : [value], span }] };
      }
      case "colour":
        return { kind: "colours", steps: [{ value: expression.colour, span: expression.span }] };
      case "name":
        return this.#lookUp(expression.name, expression.span, blanks);
      case "range": {
        const from = this.#oneNumber(expression.from, blanks);
        const to = this.#oneNumber(expression.to, blanks);
        const length = Math.abs(to - from) + 1;
        this.#spend(length, expression.span);
        const step = to < from ? -1 : 1;
        const { span } = expression;
        return { kind: "numbers", steps: Array.from({ length }, (_, i) => ({ value: [from + i * step], span })) };
      }
      case "together":
        return expression.parts
          .map((part) => this.#numbersFrom(part, blanks))
          .reduce((a, b) => this.#merge(a, b, expression.span));
      case "repeat": {
        const times = this.#oneNumber(expression.times, blanks, MAX_STEPS);
        const body = this.#evaluate(expression.body, blanks);
        this.#reserve(body.steps.length * times, expression.span);
        return withSteps(body, Array.from({ length: times }, () => body.steps as readonly Step<never>[]).flat());
      }
      case "sequence": {
        const parts = expression.parts.map((part) => this.#evaluate(part, blanks));
        this.#reserve(parts.reduce((sum, part) => sum + part.steps.length, 0), expression.span);
        return join(parts, expression.parts.map((part) => part.span));
      }
      case "call":
        return this.#call(expression, blanks);
    }
  }

  #lookUp(name: string, span: Span, blanks: Blanks): Value {
    const blank = blanks.get(name);
    if (blank) return blank;
    const definition = this.#definitions.get(name);
    if (definition) {
      definition.used = true;
      if (definition.lambda) {
        const { parameters } = definition.lambda;
        const example = `${name}(${parameters.map((_, i) => i + 1).join(", ")})`;
        throw new SourceError(`\`${name}\` has blanks to fill in`, span, `for example: ${example}`);
      }
      if (!definition.value) throw new AlreadyReported(span);
      return definition.value;
    }
    const yarn = YARN_COLOURS.get(name);
    if (yarn) return { kind: "colours", steps: [{ value: yarn, span }] };
    const builtin = BUILTINS.get(name);
    if (builtin) {
      throw new SourceError(`\`${name}\` is a function and needs brackets`, span, `write it as ${builtin.usage}`);
    }
    throw this.#unknown(name, span, [...blanks.keys(), ...this.#definitions.keys(), ...YARN_COLOURS.keys()]);
  }

  #unknown(name: string, span: Span, candidates: Iterable<string>): SourceError {
    if (/^x\d*$/i.test(name)) {
      return new SourceError(`\`${name}\` is not defined`, span, "write a repeat with *, as in (1 2) * 3");
    }
    const guess = closest(name, candidates);
    const help = guess ? `did you mean \`${guess}\`?` : `names have to be defined first, as in: let ${name} = 1 2 3 4`;
    return new SourceError(`\`${name}\` is not defined`, span, help);
  }

  #numbersFrom(expression: Expression, blanks: Blanks): Numbers {
    return requireNumbers(this.#evaluate(expression, blanks), expression.span);
  }

  /** The value of an expression that has to be one plain number, such as a count. */
  #oneNumber(expression: Expression, blanks: Blanks, most: number = MAX_NUMBER): number {
    // Counts can be far higher than shaft numbers, so they do not go through the usual check.
    if (expression.kind === "number") {
      if (expression.value < 1 || expression.value > most) {
        throw new SourceError(`this number can be from 1 to ${most.toLocaleString("en-US")}`, expression.span);
      }
      return expression.value;
    }
    const { steps } = this.#numbersFrom(expression, blanks);
    const only = steps[0]!.value;
    if (steps.length !== 1 || only.length !== 1) {
      const what = steps.length > 1 ? describeSteps(steps.length) : only.length === 0 ? "0" : "several numbers at once";
      throw new SourceError(`this has to be one number, but it is ${what}`, expression.span);
    }
    return only[0]!;
  }

  #merge(a: Numbers, b: Numbers, span: Span): Numbers {
    const length = Math.max(a.steps.length, b.steps.length);
    const fits = ({ steps }: Numbers): boolean => steps.length === length || steps.length === 1;
    if (!fits(a) || !fits(b)) {
      throw new SourceError(
        `\`+\` joins ${describeSteps(a.steps.length)} to ${describeSteps(b.steps.length)}`,
        span,
        "both sides need the same number of steps, or one of them just one",
      );
    }
    this.#spend(length, span);
    const steps = Array.from({ length }, (_, i) => {
      const left = a.steps[a.steps.length === 1 ? 0 : i]!;
      const right = b.steps[b.steps.length === 1 ? 0 : i]!;
      return { value: [...new Set([...left.value, ...right.value])].sort((x, y) => x - y), span: left.span };
    });
    return { kind: "numbers", steps };
  }

  #call(expression: Extract<Expression, { kind: "call" }>, blanks: Blanks): Value {
    const { name, nameSpan, values, span } = expression;
    const builtin = BUILTINS.get(name);
    if (!builtin) {
      const lambda = this.#lambda(name, nameSpan, blanks);
      if (values.length !== lambda.parameters.length) {
        const wanted = lambda.parameters.map((p) => p.name).join(", ");
        throw new SourceError(
          `\`${name}\` has ${count(lambda.parameters.length, "blank")} to fill in, but is given ${count(values.length, "value")}`,
          span,
          `write it as ${name}(${wanted})`,
        );
      }
      return this.#apply(lambda, values.map((value) => this.#argument(value, blanks)));
    }
    if (values.length < builtin.fewest || values.length > builtin.most) {
      const wanted = builtin.most === Infinity ? `at least ${count(builtin.fewest, "value")}` : count(builtin.fewest, "value");
      throw new SourceError(
        `\`${name}\` takes ${wanted}, but is given ${values.length}`,
        span,
        `write it as ${builtin.usage}`,
      );
    }
    const at = (index: number): Argument => values[index]!;
    const call: Call = {
      span,
      count: values.length,
      spanOf: (index) => at(index).span,
      value: (index) => this.#argument(at(index), blanks),
      numbers: (index) => requireNumbers(this.#argument(at(index), blanks), at(index).span),
      number: (index) => {
        const argument = at(index);
        if (argument.kind === "ratio") throw misplacedRatio(argument.span);
        return this.#oneNumber(argument, blanks, MAX_STEPS);
      },
      ratio: (index) => {
        const argument = at(index);
        if (argument.kind !== "ratio") {
          throw new SourceError(`\`${name}\` needs a ratio`, argument.span, "for example: twill(2/2)");
        }
        return argument.parts;
      },
      applyEach: (index, steps) => {
        const argument = at(index);
        if (argument.kind !== "name") {
          throw new SourceError("this has to be the name of a function", argument.span, `write it as ${builtin.usage}`);
        }
        const lambda = this.#lambda(argument.name, argument.span, blanks);
        if (lambda.parameters.length !== 1) {
          throw new SourceError(
            `\`each\` fills in one blank, but \`${argument.name}\` has ${lambda.parameters.length}`,
            argument.span,
          );
        }
        const results: Value[] = [];
        let total = 0;
        for (const step of steps.steps) {
          const result = this.#apply(lambda, [withSteps(steps, [step])]);
          total += result.steps.length;
          this.#checkLength(total, span);
          results.push(result);
        }
        return join(results, results.map(() => argument.span));
      },
      reserve: (steps) => this.#reserve(steps, span),
    };
    const result = builtin.run(call);
    this.#reserve(result.steps.length, span);
    return result;
  }

  /** Finds a function defined with `let`. */
  #lambda(name: string, span: Span, blanks: Blanks): NonNullable<Definition["lambda"]> {
    const definition = blanks.has(name) ? undefined : this.#definitions.get(name);
    if (definition) definition.used = true;
    if (definition?.lambda) return definition.lambda;
    if (definition && !definition.value) throw new AlreadyReported(span);
    if (definition || blanks.has(name) || YARN_COLOURS.has(name)) {
      throw new SourceError(
        `\`${name}\` has no blanks to fill in`,
        span,
        `to put things side by side, leave a space: ${name} (…)`,
      );
    }
    const functions = [...this.#definitions].flatMap(([key, d]) => (d.lambda ? [key] : []));
    throw this.#unknown(name, span, [...functions, ...BUILTINS.keys()]);
  }

  #apply(lambda: NonNullable<Definition["lambda"]>, values: readonly Value[]): Value {
    return this.#evaluate(lambda.body, new Map(lambda.parameters.map((p, i) => [p.name, values[i]!])));
  }

  #argument(argument: Argument, blanks: Blanks): Value {
    if (argument.kind === "ratio") throw misplacedRatio(argument.span);
    return this.#evaluate(argument, blanks);
  }

  // Limits

  #checkLength(steps: number, span: Span): void {
    if (steps <= MAX_STEPS) return;
    throw new SourceError(
      `this makes ${describeSteps(steps)}, and the most is ${MAX_STEPS.toLocaleString("en-US")}`,
      span,
    );
  }

  /** Checks a sequence's length before it is built. */
  #reserve(steps: number, span: Span): void {
    this.#checkLength(steps, span);
    this.#spend(steps, span);
  }

  #spend(work: number, span: Span): void {
    if (this.#work > MAX_WORK) throw new AlreadyReported(span);
    this.#work += work;
    if (this.#work > MAX_WORK) throw new SourceError("this file is too much work to expand", span);
  }

  // The finished draft

  finish(hasParseErrors: boolean): Draft | undefined {
    const threading = this.#numberSequence("threading");
    const tieup = this.#numberSequence("tieup");
    const treadling = this.#numberSequence("treadling");
    const plan = this.#numberSequence("liftplan");
    const warp = this.#colourSequence("warp");
    const weft = this.#colourSequence("weft");

    // A statement that could not be read is not missing, and saying so would mislead.
    if (!hasParseErrors) this.#checkNothingMissing();
    this.#checkOneKindOfLift();
    const moving = tieup ?? plan;
    if (threading && moving) this.#checkShafts(threading, moving);
    if (tieup && treadling) this.#checkTreadles(tieup, treadling);
    this.#checkUnused();
    if (!threading || (!plan && (!tieup || !treadling)) || this.#hasErrors()) return undefined;

    const treadleCount = plan ? 0 : (this.#numbers.get("treadles")?.value ?? tieup!.steps.length);
    const ends = this.#numbers.get("ends")?.value;
    const picks = this.#numbers.get("picks")?.value;
    const maxFloat = this.#numbers.get("maxfloat")?.value;
    const draft: Draft = {
      title: this.#title,
      notes: this.#notes,
      shafts: this.#numbers.get("shafts")?.value ?? Math.max(1, highest(threading), highest(moving!)),
      treadles: treadleCount,
      shed: this.#shed,
      threading: valuesOf(threading),
      lift: plan
        ? { kind: "plan", plan: valuesOf(plan) }
        : { kind: "treadles", tieup: padTo(valuesOf(tieup!), treadleCount), treadling: valuesOf(treadling!) },
      warp: warp?.steps.map((step) => step.value) ?? [DEFAULT_WARP],
      weft: weft?.steps.map((step) => step.value) ?? [DEFAULT_WEFT],
      ...(ends === undefined ? {} : { ends }),
      ...(picks === undefined ? {} : { picks }),
      ...(maxFloat === undefined ? {} : { maxFloat }),
    };
    this.#checkSize(draft, (plan ?? treadling)!.steps.length);
    return this.#hasErrors() ? undefined : draft;
  }

  #hasErrors(): boolean {
    return this.diagnostics.some((d) => d.severity === "error");
  }

  #numberSequence(word: SequenceWord): Numbers | undefined {
    const found = this.#sequences.get(word);
    if (!found?.value) return undefined;
    if (found.value.kind === "numbers") return found.value;
    const what = word === "treadling" ? "treadle" : "shaft";
    this.#attempt(() => {
      throw new SourceError(`\`${word}\` needs ${what} numbers, but this is a colour`, found.bodySpan);
    });
    return undefined;
  }

  #colourSequence(word: "warp" | "weft"): Colours | undefined {
    const found = this.#sequences.get(word);
    if (!found?.value) return undefined;
    if (found.value.kind === "colours") return found.value;
    this.#attempt(() => {
      throw new SourceError(
        `\`${word}\` needs colours, but this is a number`,
        found.bodySpan,
        `for example: ${word}: indigo * 4 cream * 2`,
      );
    });
    return undefined;
  }

  #checkNothingMissing(): void {
    const missing = (message: string, help: string): void => {
      this.diagnostics.push({ severity: "error", message, help });
    };
    const has = (word: SequenceWord): boolean => this.#sequences.has(word);
    if (!has("threading")) missing("this draft has no threading", "for example: threading: 1 2 3 4");
    if (has("liftplan")) return;
    if (!has("tieup") && !has("treadling")) {
      missing("this draft does not say how the shafts move", "add `tieup` and `treadling`, or a `liftplan`");
    } else if (!has("tieup")) {
      missing("this draft has a treadling but no tie-up", "for one shaft on each treadle, write: tieup: 1..4");
    } else if (!has("treadling")) {
      missing("this draft has a tie-up but no treadling", "for example: treadling: 1 2 3 4");
    }
  }

  #checkOneKindOfLift(): void {
    const plan = this.#sequences.get("liftplan");
    const other = this.#sequences.get("tieup") ?? this.#sequences.get("treadling");
    if (!plan || !other) return;
    this.#attempt(() => {
      throw new SourceError(
        "a draft has either a lift plan or a tie-up and treadling, not both",
        plan.span,
        "a lift plan already says which shafts move on each pick",
      );
    });
  }

  #checkShafts(threading: Numbers, moving: Numbers): void {
    const limit = this.#numbers.get("shafts");
    if (limit) {
      for (const sequence of [threading, moving]) {
        this.#checkRange(sequence, limit.value, (n) => `there is no shaft ${n}: this loom has ${limit.value}`);
      }
      return;
    }
    // Without a stated number of shafts, one that nothing is threaded on is probably a slip.
    const threaded = new Set(threading.steps.flatMap((step) => step.value));
    const idle = moving.steps.find((step) => step.value.some((shaft) => !threaded.has(shaft)));
    const shaft = idle?.value.find((n) => !threaded.has(n));
    if (idle && shaft !== undefined) {
      this.#warn(`shaft ${shaft} moves, but no end is threaded on it`, idle.span);
    }
  }

  #checkTreadles(tieup: Numbers, treadling: Numbers): void {
    const limit = this.#numbers.get("treadles");
    const tied = tieup.steps.length;
    if (limit && tied > limit.value) {
      this.#attempt(() => {
        throw new SourceError(
          `the tie-up has ${tied} treadles, but this loom has ${limit.value}`,
          tieup.steps[limit.value]!.span,
        );
      });
      return;
    }
    this.#checkRange(treadling, tied, (n) => `treadle ${n} is not in the tie-up, which has ${tied}`);
  }

  /** Reports numbers that are too high, once for each place they are written. */
  #checkRange(sequence: Numbers, most: number, message: (n: number) => string): void {
    const reported = new Set<number>();
    for (const step of sequence.steps) {
      const over = step.value.find((n) => n > most);
      if (over === undefined || reported.has(step.span.start)) continue;
      reported.add(step.span.start);
      this.diagnostics.push({ severity: "error", message: message(over), span: step.span });
    }
  }

  #checkUnused(): void {
    for (const [name, definition] of this.#definitions) {
      if (!definition.used) this.#warn(`\`${name}\` is never used`, definition.span);
    }
  }

  #checkSize(draft: Draft, pickRepeat: number): void {
    const crossings = draft.threading.length * pickRepeat;
    if (crossings > MAX_CROSSINGS) {
      this.diagnostics.push({
        severity: "error",
        message: `one repeat has ${crossings.toLocaleString("en-US")} crossings, and the most is ${MAX_CROSSINGS.toLocaleString("en-US")}`,
        help: "write one repeat, and set the size of the cloth with `ends` and `picks`",
      });
    }
    const meets = [
      { word: "ends", structure: draft.threading.length, colours: draft.warp.length, set: draft.ends },
      { word: "picks", structure: pickRepeat, colours: draft.weft.length, set: draft.picks },
    ];
    for (const { word, structure, colours, set } of meets) {
      const size = lcm(structure, colours);
      if (set !== undefined || size <= MAX_STEPS) continue;
      this.diagnostics.push({
        severity: "error",
        message: `the structure repeats every ${structure} ${word} and the colours every ${colours}, so they only meet after ${size.toLocaleString("en-US")}`,
        help: `say how big the cloth is, for example: ${word} 400`,
      });
    }
  }
}

/** Stops a statement whose trouble has been reported already, such as using a name with a bad definition. */
class AlreadyReported extends SourceError {
  constructor(span: Span) {
    super("this depends on a definition with an error", span);
  }
}

function requireNumbers(value: Value, span: Span): Numbers {
  if (value.kind === "numbers") return value;
  throw new SourceError("this needs numbers, but it is a colour", span);
}

function misplacedRatio(span: Span): SourceError {
  return new SourceError("a ratio only makes sense in a twill", span, "for example: twill(2/2)");
}

function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

function valuesOf(sequence: Numbers): NumberSet[] {
  return sequence.steps.map((step) => step.value);
}

function highest(sequence: Numbers): number {
  return sequence.steps.reduce((most, step) => Math.max(most, step.value.at(-1) ?? 0), 0);
}

function padTo(sets: readonly NumberSet[], length: number): NumberSet[] {
  return Array.from({ length }, (_, i) => sets[i] ?? []);
}
