import { DEFAULT_WARP, DEFAULT_WEFT, numberSet, type Draft, type NumberSet } from "../core/draft.ts";
import { MAX_NUMBER, MAX_STEPS, whyTooBig } from "../core/limits.ts";
import { lcm } from "../core/math.ts";
import { BUILTINS, type Call } from "./builtins.ts";
import { YARN_COLOURS } from "./colours.ts";
import { SourceError, type Diagnostic, type Span } from "./diagnostics.ts";
import { STATEMENT_WORDS } from "./lexer.ts";
import { parse } from "./parser.ts";
import { closest, OTHER_WORDS } from "./suggest.ts";
import type { Argument, Expression, NumberWord, Parameter, SequenceWord, Statement } from "./syntax.ts";
import {
  describeSteps,
  join,
  MAX_WORK,
  withSteps,
  type Colours,
  type Numbers,
  type Step,
  type Value,
} from "./values.ts";

/** Expressions inside expressions, calls included, beyond this would overflow the call stack. */
const MAX_DEPTH = 400;

/** How many unknown names get a guess at what was meant. */
const MAX_GUESSES = 50;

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
  readonly lambda?: Lambda;
}

/** A sequence with blanks to fill in. */
interface Lambda {
  readonly parameters: readonly Parameter[];
  readonly body: Expression;
}

/** The blanks of a function and what fills them. */
type Blanks = ReadonlyMap<string, Value>;

const NO_BLANKS: Blanks = new Map();

class Compiler {
  readonly diagnostics: Diagnostic[] = [];
  readonly #reported = new Set<string>();
  readonly #definitions = new Map<string, Definition>();
  readonly #numbers = new Map<NumberWord, { value: number; span: Span }>();
  /** Present but undefined when the statement was there and had an error. */
  readonly #sequences = new Map<SequenceWord, { value: Value | undefined; span: Span; bodySpan: Span }>();
  readonly #seen = new Set<string>();
  /** Yarn colours used so far. Defining one afterwards would give the name two meanings. */
  readonly #usedYarns = new Set<string>();
  readonly #notes: string[] = [];
  #title = "";
  #shed: Draft["shed"] = "rising";
  #work = 0;
  #depth = 0;
  #guesses = 0;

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
      if (!(error instanceof AlreadyReported)) this.#report(error.diagnostic);
      this.#depth = depth;
      return undefined;
    }
  }

  /** Adds a diagnostic, unless the same thing has been said about the same place. */
  #report(diagnostic: Diagnostic): void {
    const { message, span } = diagnostic;
    const key = `${span?.start}-${span?.end} ${message}`;
    if (!this.#reported.has(key)) this.diagnostics.push(diagnostic);
    this.#reported.add(key);
  }

  /** Reports an error without stopping. Without a span, it is about something missing. */
  #error(message: string, span: Span | undefined, help?: string): void {
    this.#report({ severity: "error", message, ...(span ? { span } : {}), ...(help === undefined ? {} : { help }) });
  }

  #warn(message: string, span: Span): void {
    this.#report({ severity: "warning", message, span });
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
          const lambda = { parameters, body };
          this.#define(name, span, this.#attempt(() => this.#checkFunction(name, lambda)) ? { lambda } : {});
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
        return;
      }
      case "broken":
        if (!this.#definitions.has(statement.name)) this.#define(statement.name, statement.span, {});
    }
  }

  #once(word: string, span: Span): void {
    if (this.#seen.has(word)) {
      const help = word === "draft" ? "a file describes one draft" : "remove one of them";
      throw new SourceError(`\`${word}\` is given twice`, span, help);
    }
    this.#seen.add(word);
  }

  #define(name: string, span: Span, what: Pick<Definition, "value" | "lambda">): void {
    if (BUILTINS.has(name)) throw new SourceError(`\`${name}\` is a built-in function; choose another name`, span);
    if (this.#definitions.has(name)) throw new SourceError(`\`${name}\` is already defined`, span);
    if (this.#usedYarns.has(name)) {
      throw new SourceError(
        `\`${name}\` has already been used as a yarn colour`,
        span,
        "define it before the first place it is used, or choose another name",
      );
    }
    this.#definitions.set(name, { span, used: false, ...what });
  }

  /**
   * Looks up every name in a function's body when the function is defined.
   *
   * Without this, a name could be defined after the function that uses it, and
   * from there a function could use itself and never end.
   */
  #checkFunction(self: string, { parameters, body }: Lambda): true {
    const blanks = new Set(parameters.map((p) => p.name));
    for (const { name, span } of parameters) {
      if (BUILTINS.has(name)) throw new SourceError(`\`${name}\` is a built-in function; choose another name`, span);
    }
    const checkName = (name: string, span: Span): void => {
      if (name === self && !blanks.has(name)) {
        throw new SourceError(`\`${name}\` cannot use itself`, span, "a function can only use names defined before it");
      }
      if (blanks.has(name) || BUILTINS.has(name)) return;
      const definition = this.#definitions.get(name);
      if (definition) definition.used = true;
      else if (YARN_COLOURS.has(name)) this.#usedYarns.add(name);
      else throw this.#unknown(name, span, blanks);
    };
    let depth = 0;
    const visit = (part: Argument): void => {
      if (++depth > MAX_DEPTH) throw new SourceError("this goes too many levels deep", part.span);
      visitParts(part);
      depth--;
    };
    const visitParts = (part: Argument): void => {
      switch (part.kind) {
        case "number":
        case "colour":
          return;
        case "name":
          return checkName(part.name, part.span);
        case "range":
          visit(part.from);
          return visit(part.to);
        case "repeat":
          visit(part.body);
          return visit(part.times);
        case "together":
        case "sequence":
        case "ratio":
          return part.parts.forEach(visit);
        case "call":
          checkName(part.name, part.nameSpan);
          return part.values.forEach(visit);
      }
    };
    visit(body);
    return true;
  }

  // Expressions

  #evaluate(expression: Expression, blanks: Blanks): Value {
    this.#spend(1, expression.span);
    if (++this.#depth > MAX_DEPTH) throw new SourceError("this goes too many levels deep", expression.span);
    const value = this.#expand(expression, blanks);
    this.#depth--;
    return value;
  }

  #expand(expression: Expression, blanks: Blanks): Value {
    switch (expression.kind) {
      case "number": {
        // Whether a number is a shaft, a treadle or a count is only known once it is used.
        const { value, span } = expression;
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
        return this.#merge(expression.parts.map((part) => this.#numbersFrom(part, blanks)), expression.span);
      case "repeat": {
        const times = this.#oneNumber(expression.times, blanks);
        const body = this.#evaluate(expression.body, blanks);
        this.#reserve(body.steps.length * times, expression.span);
        return withSteps(body, Array.from({ length: times }, () => body.steps as readonly Step<never>[]).flat());
      }
      case "sequence": {
        let total = 0;
        const parts = expression.parts.map((part) => {
          const value = this.#evaluate(part, blanks);
          total += value.steps.length;
          this.#checkLength(total, expression.span);
          return value;
        });
        this.#spend(total, expression.span);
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
    if (yarn) {
      this.#usedYarns.add(name);
      return { kind: "colours", steps: [{ value: yarn, span }] };
    }
    const builtin = BUILTINS.get(name);
    if (builtin) {
      throw new SourceError(`\`${name}\` is a function and needs brackets`, span, `write it as ${builtin.usage}`);
    }
    throw this.#unknown(name, span, blanks.keys());
  }

  #unknown(name: string, span: Span, blanks: Iterable<string>): SourceError {
    if (/^x\d*$/i.test(name)) {
      return new SourceError(`\`${name}\` is not defined`, span, "write a repeat with *, as in (1 2) * 3");
    }
    // Comparing names takes time, and nobody reads the hundredth guess.
    if (++this.#guesses > MAX_GUESSES) return new SourceError(`\`${name}\` is not defined`, span);
    const own = closest(name, [...blanks, ...this.#definitions.keys()]);
    const usual = own ? undefined : OTHER_WORDS.get(name.toLowerCase());
    if (usual) return new SourceError(`\`${name}\` is not defined`, span, `the word for that here is \`${usual}\``);
    const guess = own ?? closest(name, [...YARN_COLOURS.keys(), ...BUILTINS.keys(), ...STATEMENT_WORDS]);
    const help = guess ? `did you mean \`${guess}\`?` : `names have to be defined first, as in: let ${name} = 1 2 3 4`;
    return new SourceError(`\`${name}\` is not defined`, span, help);
  }

  #numbersFrom(expression: Expression, blanks: Blanks): Numbers {
    return requireNumbers(this.#evaluate(expression, blanks), expression.span);
  }

  /** The value of an expression that has to be one plain number, such as a count. */
  #oneNumber(expression: Expression, blanks: Blanks, least = 1): number {
    const { steps } = this.#numbersFrom(expression, blanks);
    const only = steps[0]!.value;
    if (steps.length !== 1 || only.length > 1) {
      const what = steps.length > 1 ? describeSteps(steps.length) : "several numbers at once";
      throw new SourceError(`this has to be one number, but it is ${what}`, expression.span);
    }
    const number = only[0] ?? 0;
    if (number < least || number > MAX_STEPS) {
      throw new SourceError(`this number can be from 1 to ${MAX_STEPS.toLocaleString("en-US")}`, expression.span);
    }
    return number;
  }

  /** Joins sequences step by step. A sequence of one step goes with every step of the others. */
  #merge(parts: readonly Numbers[], span: Span): Numbers {
    const longest = parts.reduce((a, b) => (b.steps.length > a.steps.length ? b : a)).steps.length;
    const misfit = parts.find(({ steps }) => steps.length !== longest && steps.length !== 1);
    if (misfit) {
      const [first, second] = misfit === parts[0] ? [misfit.steps.length, longest] : [longest, misfit.steps.length];
      throw new SourceError(
        `\`+\` joins ${describeSteps(first)} to ${describeSteps(second)}`,
        span,
        "both sides need the same number of steps, or one of them just one",
      );
    }
    const steps: Step<NumberSet>[] = [];
    for (let i = 0; i < longest; i++) {
      const joined = parts.flatMap(({ steps: from }) => from[from.length === 1 ? 0 : i]!.value);
      this.#spend(1 + joined.length, span);
      steps.push({ value: numberSet(joined), span });
    }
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
    const value = (index: number): Value => {
      const result = this.#argument(at(index), blanks);
      // A named sequence is free to look up, but the function is about to go through it.
      this.#spend(result.steps.length, span);
      return result;
    };
    const call: Call = {
      span,
      count: values.length,
      spanOf: (index) => at(index).span,
      value,
      numbers: (index) => requireNumbers(value(index), at(index).span),
      number: (index) => {
        const argument = at(index);
        if (argument.kind === "ratio") throw misplacedRatio(argument.span);
        return this.#oneNumber(argument, blanks);
      },
      ratio: (index) => {
        const argument = at(index);
        if (argument.kind !== "ratio") {
          throw new SourceError(`\`${name}\` needs a ratio`, argument.span, "for example: twill(2/2)");
        }
        return argument.parts.map((part) => this.#oneNumber(part, blanks, 0));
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
      reserve: (steps, numbers = 1) => {
        this.#checkLength(steps, span);
        this.#spend(steps * numbers, span);
      },
    };
    const result = builtin.run(call);
    this.#checkLength(result.steps.length, span);
    return result;
  }

  /** Finds a function defined with `let`. */
  #lambda(name: string, span: Span, blanks: Blanks): Lambda {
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
    if (BUILTINS.has(name)) {
      throw new SourceError("`each` needs a function made with `let`", span, "for example: let unit(k) = 1 k 2 k");
    }
    throw this.#unknown(name, span, blanks.keys());
  }

  #apply(lambda: Lambda, values: readonly Value[]): Value {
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
    const idleTreadles = plan && this.#numbers.get("treadles");
    if (idleTreadles) this.#warn("`treadles` does nothing in a draft with a lift plan", idleTreadles.span);
    this.#checkUnused();
    if (!threading || (!plan && (!tieup || !treadling)) || this.#hasErrors()) return undefined;

    const treadleCount = plan ? 0 : (this.#numbers.get("treadles")?.value ?? tieup!.steps.length);
    const ends = this.#numbers.get("ends")?.value;
    const picks = this.#numbers.get("picks")?.value;
    const maxFloat = this.#numbers.get("maxfloat")?.value;
    const layers = this.#numbers.get("layers")?.value;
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
      ...(layers === undefined ? {} : { layers }),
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
    this.#error(`\`${word}\` needs ${what} numbers, but this is a colour`, found.bodySpan);
    return undefined;
  }

  #colourSequence(word: "warp" | "weft"): Colours | undefined {
    const found = this.#sequences.get(word);
    if (!found?.value) return undefined;
    if (found.value.kind === "colours") return found.value;
    this.#error(
      `\`${word}\` needs colours, but this is a number`,
      found.bodySpan,
      `for example: ${word}: indigo * 4 cream * 2`,
    );
    return undefined;
  }

  #checkNothingMissing(): void {
    const missing = (message: string, help: string): void => this.#error(message, undefined, help);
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
    this.#error(
      "a draft has either a lift plan or a tie-up and treadling, not both",
      plan.span,
      "a lift plan already says which shafts move on each pick",
    );
  }

  #checkShafts(threading: Numbers, moving: Numbers): void {
    const limit = this.#numbers.get("shafts");
    for (const sequence of [threading, moving]) {
      this.#checkRange(sequence, limit?.value ?? MAX_NUMBER, (tooHigh, isOne) => {
        if (!limit) return `${isOne ? "shaft" : "shafts"} ${tooHigh} ${isOne ? "is" : "are"} too high; the most is ${MAX_NUMBER}`;
        return `there ${isOne ? "is no shaft" : "are no shafts"} ${tooHigh}: this loom has ${limit.value}`;
      });
    }
    if (limit) return;
    // Without a stated number of shafts, one that nothing is threaded on is probably a slip.
    const threaded = new Set<number>();
    for (const shafts of new Set(valuesOf(threading))) for (const shaft of shafts) threaded.add(shaft);
    const idle = moving.steps.find((step) => step.value.some((shaft) => !threaded.has(shaft)));
    const shaft = idle?.value.find((n) => !threaded.has(n));
    if (idle && shaft !== undefined) {
      this.#warn(`shaft ${shaft} moves, but no end is threaded on it`, idle.span);
    }
  }

  #checkTreadles(tieup: Numbers, treadling: Numbers): void {
    const limit = this.#numbers.get("treadles")?.value;
    const tied = tieup.steps.length;
    if (tied > (limit ?? MAX_NUMBER)) {
      const most = limit === undefined ? `the most is ${MAX_NUMBER}` : `this loom has ${limit}`;
      this.#error(`the tie-up has ${tied} treadles, but ${most}`, tieup.steps[limit ?? MAX_NUMBER]!.span);
      return;
    }
    this.#checkRange(treadling, tied, (tooHigh, isOne) =>
      `${isOne ? "treadle" : "treadles"} ${tooHigh} ${isOne ? "is" : "are"} not in the tie-up, which has ${tied}`,
    );
  }

  /** Reports numbers that are too high, once for each place they are written. */
  #checkRange(sequence: Numbers, most: number, message: (tooHigh: string, isOne: boolean) => string): void {
    const places = new Map<Span, { lowest: number; highest: number }>();
    for (const { value, span } of sequence.steps) {
      // Numbers in a step are in order, so the last is the highest.
      const highest = value.at(-1) ?? 0;
      if (highest <= most) continue;
      const lowest = value.find((n) => n > most)!;
      const place = places.get(span);
      if (place) {
        place.lowest = Math.min(place.lowest, lowest);
        place.highest = Math.max(place.highest, highest);
      } else {
        places.set(span, { lowest, highest });
      }
    }
    for (const [span, { lowest, highest }] of places) {
      const isOne = lowest === highest;
      this.#error(message(isOne ? String(lowest) : `${lowest} to ${highest}`, isOne), span);
    }
  }

  #checkUnused(): void {
    for (const [name, definition] of this.#definitions) {
      if (!definition.used) this.#warn(`\`${name}\` is never used`, definition.span);
    }
  }

  #checkSize(draft: Draft, pickRepeat: number): void {
    const tooBig = whyTooBig(draft);
    if (tooBig) this.#error(tooBig.message, undefined, tooBig.help);
    const meets = [
      { word: "ends", structure: draft.threading.length, colours: draft.warp.length, set: draft.ends },
      { word: "picks", structure: pickRepeat, colours: draft.weft.length, set: draft.picks },
    ];
    for (const { word, structure, colours, set } of meets) {
      const size = lcm(structure, colours);
      if (set !== undefined || size <= MAX_STEPS) continue;
      this.#error(
        `the structure repeats every ${structure} ${word} and the colours every ${colours}, so they only meet after ${size.toLocaleString("en-US")}`,
        undefined,
        `say how big the cloth is, for example: ${word} 400`,
      );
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
  throw new SourceError("this needs numbers, but it is a colour", span, "to repeat a colour, put it first, as in indigo * 4");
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
