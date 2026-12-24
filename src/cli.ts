#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { parseArgs } from "node:util";
import {
  check,
  colourCloth,
  compile,
  describeCloth,
  describeFloat,
  describeTabby,
  draftFromGrid,
  drawCloth,
  drawDraft,
  formatDiagnostic,
  Grid,
  GridError,
  decodeText,
  readWif,
  reduceTreadles,
  repeats,
  textDraft,
  toSource,
  whyTooBig,
  WifError,
  windowOf,
  MAX_VIEW,
  writeSteps,
  writeWif,
  type Diagnostic,
  type Draft,
  type Report,
  type ViewOptions,
} from "./index.ts";

const HELP = `Heddle: a small language for designing woven cloth

Usage: node src/cli.ts <command> <file> [options]

Commands:
  check     Look for mistakes, and say whether the cloth will hold together
  show      Draw the draft here in the terminal, or the cloth with --view cloth
  draw      Write a picture of the draft or the cloth as an SVG file
  steps     Write the instructions for weaving it
  wif       Write a WIF file for other weaving software
  import    Turn a WIF file into Heddle source
  solve     Turn a grid of # and . into a draft on the fewest shafts, one for each end
  treadles  Rewrite a draft to press up to two treadles at a time, if that saves any

Options:
  -o, --output <file>   Write to a file instead of the screen
  --view <what>         For draw and show: draft, cloth or back (default: draft)
  --ends <n>            For draw and show: how many ends to show, up to 1000
  --picks <n>           For draw and show: how many picks to show, up to 1000
  --first-end <side>    For draw and show: put end 1 on the right (default) or left
  --first-pick <place>  For draw and show: put pick 1 at the top (default for a draft)
                        or the bottom (default for cloth, as it is on the loom)
  --json                For check: report as JSON
  -h, --help            Show this help
  -v, --version         Show the version

Use - as the file to read from standard input.
Check ends with status 1 if it finds a problem. A command that cannot run ends with status 2.
`;

/** Something the person has to put right about how they called the program. */
class UsageError extends Error {}

const OPTIONS = {
  output: { type: "string", short: "o" },
  view: { type: "string" },
  ends: { type: "string" },
  picks: { type: "string" },
  "first-end": { type: "string" },
  "first-pick": { type: "string" },
  json: { type: "boolean" },
  help: { type: "boolean", short: "h" },
  version: { type: "boolean", short: "v" },
} as const;

type Options = ReturnType<typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true }>>["values"];

const VIEW_OPTIONS = ["view", "ends", "picks", "first-end", "first-pick"] as const;

/** Which options each command understands, so that a misplaced one is not silently ignored. */
const COMMANDS: Record<string, { options: readonly (keyof Options)[]; run: (file: string, options: Options) => number }> = {
  check: { options: ["json"], run: runCheck },
  show: { options: VIEW_OPTIONS, run: runShow },
  draw: { options: ["output", ...VIEW_OPTIONS], run: runDraw },
  steps: { options: ["output"], run: (file, options) => write(writeSteps(load(file)), options) },
  wif: { options: ["output"], run: (file, options) => write(writeWif(load(file)), options) },
  treadles: { options: ["output"], run: runTreadles },
  import: { options: ["output"], run: runImport },
  solve: { options: ["output"], run: runSolve },
};

function main(args: readonly string[]): number {
  let parsed;
  try {
    parsed = parseArgs({ args: [...args], options: OPTIONS, allowPositionals: true });
  } catch (error) {
    throw new UsageError((error as Error).message);
  }
  const { values: options, positionals } = parsed;
  if (options.version) {
    process.stdout.write(`${version()}\n`);
    return 0;
  }
  const [name, file, ...rest] = positionals;
  if (options.help || name === undefined) {
    (options.help ? process.stdout : process.stderr).write(HELP);
    return options.help ? 0 : 2;
  }
  const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name]! : undefined;
  if (!command) throw new UsageError(`there is no command called "${name}"`);
  if (file === undefined) throw new UsageError(`${name} needs a file`);
  if (rest.length > 0) throw new UsageError(`${name} takes one file, but was given ${rest.length + 1}`);
  for (const option of Object.keys(options) as (keyof Options)[]) {
    if (!command.options.includes(option)) throw new UsageError(`${name} does not take --${option}`);
  }
  return command.run(file, options);
}

// Commands

function runCheck(file: string, options: Options): number {
  const source = readSource(file);
  const { draft, diagnostics } = compile(source);
  const report = draft && check(draft);
  if (options.json) {
    process.stdout.write(`${JSON.stringify({ ok: report?.problems.length === 0, diagnostics, report: report ?? null }, null, 2)}\n`);
    return report?.problems.length === 0 ? 0 : 1;
  }
  complain(diagnostics, source, file);
  if (!draft || !report) return 1;
  process.stdout.write(describe(draft, report));
  return report.problems.length === 0 ? 0 : 1;
}

function describe(draft: Draft, report: Report): string {
  const lines: string[] = [];
  const fact = (name: string, value: string): void => void lines.push(`  ${name.padEnd(15)}${value}`);
  lines.push(draft.title || "Untitled draft", "");
  fact("Loom", `${draft.shafts} shafts, ${draft.lift.kind === "plan" ? "lift plan" : `${draft.treadles} treadles`}`);
  if (report.structure) fact("Structure", report.structure);
  for (const [name, { ends, picks }] of repeats(report)) fact(name, `${ends} ends by ${picks} picks`);
  fact("Cloth", describeCloth(report, draft));
  const { endFace, endBack, pickFace, pickBack } = report.longest;
  const longest = [endFace, endBack, pickFace, pickBack].filter((f) => f !== undefined).sort((a, b) => b.length - a.length)[0];
  if (longest) fact("Longest float", describeFloat(longest));
  fact("Face", `${Math.round(report.warpShare * 100)}% warp`);
  fact("Plain weave", report.tabby ? describeTabby(report.tabby) : "not on this threading");
  for (const problem of report.problems) lines.push("", `problem: ${problem.message}`, `  = help: ${problem.help}`);
  return `${lines.join("\n")}\n`;
}

function runShow(file: string, options: Options): number {
  return picture(file, options, textDraft, colourCloth);
}

function runDraw(file: string, options: Options): number {
  return picture(file, options, drawDraft, drawCloth);
}

function picture(
  file: string,
  options: Options,
  asDraft: (draft: Draft, view: ViewOptions) => string,
  asCloth: (draft: Draft, view: ViewOptions & { side: "face" | "back" }) => string,
): number {
  const what = oneOf(options, "view", ["draft", "cloth", "back"]) ?? "draft";
  const view = viewOptions(options);
  const draft = load(file);
  const shown = windowOf(draft, view);
  if (shown.part) process.stderr.write(`Showing ${shown.part}. Use --ends and --picks to change that.\n`);
  return write(what === "draft" ? asDraft(draft, view) : asCloth(draft, { ...view, side: what === "back" ? "back" : "face" }), options);
}

function runTreadles(file: string, options: Options): number {
  const before = load(file);
  if (before.lift.kind === "plan") process.stderr.write("The lift plan is turned into a tie-up and treadling.\n");
  const { draft, proven } = reduceTreadles(before);
  if (before.lift.kind === "treadles" && draft.treadles >= before.treadles) {
    process.stderr.write(
      draft.treadles > before.treadles
        ? `No change: this has ${before.treadles} treadles now, and pressing at most two at a time ${proven ? "would take" : "takes more; the best found is"} ${draft.treadles}.\n`
        : `No change: ${before.treadles} treadles is ${proven ? "" : "probably "}the fewest, pressing at most two at a time.\n`,
    );
    return write(toSource(before), options);
  }
  mustBeReadable(draft);
  const from = before.lift.kind === "plan" ? "" : `, from ${before.treadles}`;
  const doubt = proven ? "No fewer would do, pressing at most two at a time." : "There may be a way with fewer, but none was found in the time allowed.";
  process.stderr.write(`${draft.treadles} treadles${from}. ${doubt}\n`);
  return write(toSource(draft), options);
}

function runImport(file: string, options: Options): number {
  const { draft, warnings } = readWif(read(file));
  for (const warning of warnings) process.stderr.write(`warning: ${warning}\n`);
  return write(toSource(draft), options);
}

function runSolve(file: string, options: Options): number {
  const draft = draftFromGrid(Grid.parse(read(file)));
  mustBeReadable(draft);
  process.stderr.write(`${draft.shafts} shafts and ${draft.treadles} treadles, pressing one at a time.\n`);
  return write(toSource(draft), options);
}

/** Makes sure that Heddle could read back what it is about to write. */
function mustBeReadable(draft: Draft): void {
  const reason = whyTooBig(draft);
  if (reason) throw new UsageError(reason.message);
}

// Files and options

function read(file: string): string {
  try {
    return decodeText(readFileSync(file === "-" ? 0 : file));
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    const reason = code === "ENOENT" ? "it does not exist" : code === "EISDIR" ? "it is a folder" : (error as Error).message;
    throw new UsageError(`cannot read ${nameOf(file)}: ${reason}`);
  }
}

function readSource(file: string): string {
  const source = read(file);
  if (/^\ufeff?\s*\[wif\]/i.test(source)) {
    throw new UsageError(`${nameOf(file)} is a WIF file; turn it into Heddle source first, with the import command`);
  }
  return source;
}

function complain(diagnostics: readonly Diagnostic[], source: string, file: string): void {
  const MOST = 20;
  for (const diagnostic of diagnostics.slice(0, MOST)) {
    process.stderr.write(`${formatDiagnostic(diagnostic, source, nameOf(file))}\n\n`);
  }
  if (diagnostics.length > MOST) process.stderr.write(`and ${diagnostics.length - MOST} more\n\n`);
}

/** Compiles a file, and stops here if it has errors. */
function load(file: string): Draft {
  const source = readSource(file);
  const { draft, diagnostics } = compile(source);
  complain(diagnostics, source, file);
  if (!draft) throw new Reported();
  return draft;
}

/** Thrown when the trouble has already been explained. */
class Reported extends Error {}

function write(text: string, options: Options): number {
  if (options.output === undefined || options.output === "-") {
    process.stdout.write(text);
    return 0;
  }
  try {
    writeFileSync(options.output, text);
  } catch (error) {
    throw new UsageError(`cannot write ${options.output}: ${(error as Error).message}`);
  }
  process.stderr.write(`Wrote ${options.output}\n`);
  return 0;
}

function viewOptions(options: Options): ViewOptions {
  const view: { -readonly [K in keyof ViewOptions]: ViewOptions[K] } = {};
  for (const name of ["ends", "picks"] as const) {
    const text = options[name];
    if (text === undefined) continue;
    const number = /^\d{1,9}$/.test(text) ? Number(text) : 0;
    if (number < 1 || number > MAX_VIEW) throw new UsageError(`--${name} needs a number from 1 to ${MAX_VIEW}, not "${text}"`);
    view[name] = number;
  }
  const firstEnd = oneOf(options, "first-end", ["right", "left"]);
  const firstPick = oneOf(options, "first-pick", ["top", "bottom"]);
  if (firstEnd) view.firstEnd = firstEnd;
  if (firstPick) view.firstPick = firstPick;
  return view;
}

/** An option that has to be one of a few words. */
function oneOf<T extends string>(options: Options, name: keyof Options, words: readonly T[]): T | undefined {
  const given = options[name];
  const word = words.find((w) => w === given);
  if (given !== undefined && !word) {
    throw new UsageError(`--${name} is ${words.slice(0, -1).join(", ")} or ${words.at(-1)}, not "${given}"`);
  }
  return word;
}

const nameOf = (file: string): string => (file === "-" ? "standard input" : basename(file));

function version(): string {
  return (JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }).version;
}

// A reader such as `head` can close the pipe before everything is written, and that is not an error.
process.stdout.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EPIPE") return;
  process.stderr.write(`heddle: cannot write the answer: ${error.message}\n`);
  process.exit(2);
});

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  process.exitCode = 2;
  if (error instanceof UsageError) process.stderr.write(`heddle: ${error.message}\nUse --help to see what it can do.\n`);
  else if (error instanceof WifError || error instanceof GridError) process.stderr.write(`heddle: ${error.message}\n`);
  // Anything else is a fault in Heddle itself, so show where it happened.
  else if (!(error instanceof Reported)) console.error(error);
}
