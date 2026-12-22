#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import { parseArgs } from "node:util";
import {
  check,
  colourCloth,
  compile,
  describeFloat,
  draftFromGrid,
  drawCloth,
  drawDraft,
  formatDiagnostic,
  Grid,
  GridError,
  readWif,
  reduceTreadles,
  textDraft,
  toSource,
  WifError,
  writeSteps,
  writeWif,
  type Draft,
  type Report,
} from "./index.ts";

const HELP = `Heddle: a small language for designing woven cloth

Usage: heddle <command> <file> [options]

Commands:
  check     Look for mistakes, and say whether the cloth will hold together
  show      Draw the draft here in the terminal, or the cloth with --view cloth
  draw      Write a picture of the draft or the cloth as an SVG file
  steps     Write the instructions for weaving it
  wif       Write a WIF file for other weaving software
  import    Turn a WIF file into Heddle source
  solve     Turn a grid of # and . into the draft that weaves it on the fewest shafts
  treadles  Rewrite a draft to press two treadles at a time, so that it needs fewer

Options:
  -o, --output <file>   Write to a file instead of the screen
  --view <what>         For draw and show: draft, cloth or back (default: draft)
  --ends <n>            For draw and show: how many ends to show
  --picks <n>           For draw and show: how many picks to show
  --left                For draw and show: put end 1 on the left
  --up                  For draw and show: put pick 1 at the bottom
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
  left: { type: "boolean" },
  up: { type: "boolean" },
  json: { type: "boolean" },
  help: { type: "boolean", short: "h" },
  version: { type: "boolean", short: "v" },
} as const;

type Options = ReturnType<typeof parseArgs<{ options: typeof OPTIONS; allowPositionals: true }>>["values"];

/** Which options each command understands, so that a misplaced one is not silently ignored. */
const COMMANDS: Record<string, { options: readonly (keyof Options)[]; run: (file: string, options: Options) => number }> = {
  check: { options: ["json"], run: runCheck },
  show: { options: ["view", "ends", "picks", "left", "up"], run: runShow },
  draw: { options: ["output", "view", "ends", "picks", "left", "up"], run: runDraw },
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
  const source = read(file);
  const { draft, diagnostics } = compile(source);
  const report = draft && check(draft);
  if (options.json) {
    process.stdout.write(`${JSON.stringify({ ok: report?.problems.length === 0, diagnostics, report: report ?? null }, null, 2)}\n`);
    return report?.problems.length === 0 ? 0 : 1;
  }
  for (const diagnostic of diagnostics) process.stderr.write(`${formatDiagnostic(diagnostic, source, nameOf(file))}\n\n`);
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
  fact("Repeat", `${report.repeat.ends} ends by ${report.repeat.picks} picks`);
  fact("Cloth", report.holdsTogether ? "holds together" : "does not hold together");
  const { endFace, endBack, pickFace, pickBack } = report.longest;
  const longest = [endFace, endBack, pickFace, pickBack].filter((f) => f !== undefined).sort((a, b) => b.length - a.length)[0];
  if (longest) fact("Longest float", describeFloat(longest));
  fact("Face", `${Math.round(report.warpShare * 100)}% warp`);
  fact("Plain weave", report.tabby ? `shafts ${report.tabby[0].join("+")} against ${report.tabby[1].join("+")}` : "not on this threading");
  for (const problem of report.problems) lines.push("", `problem: ${problem.message}`, `  = help: ${problem.help}`);
  return `${lines.join("\n")}\n`;
}

function runShow(file: string, options: Options): number {
  const draft = load(file);
  const view = viewOptions(options);
  const what = options.view ?? "draft";
  if (what === "draft") process.stdout.write(textDraft(draft, view));
  else if (what === "cloth") process.stdout.write(colourCloth(draft, view));
  else throw new UsageError("show can only draw a draft or a cloth");
  return 0;
}

function runDraw(file: string, options: Options): number {
  const what = options.view ?? "draft";
  const draw = { draft: drawDraft, cloth: drawCloth, back: (d: Draft, o: object) => drawCloth(d, { ...o, side: "back" }) }[what];
  if (!draw) throw new UsageError(`--view is draft, cloth or back, not "${what}"`);
  return write(draw(load(file), viewOptions(options)), options);
}

function runTreadles(file: string, options: Options): number {
  const before = load(file);
  if (before.lift.kind === "plan") process.stderr.write("The lift plan is turned into a tie-up and treadling.\n");
  const { draft, proven } = reduceTreadles(before);
  const from = before.lift.kind === "plan" ? "" : `, from ${before.treadles}`;
  process.stderr.write(`${draft.treadles} treadles${from}. ${proven ? "No fewer would do." : "There may be a way with fewer, but none was found in the time allowed."}\n`);
  return write(toSource(draft), options);
}

function runImport(file: string, options: Options): number {
  const { draft, warnings } = readWif(read(file));
  for (const warning of warnings) process.stderr.write(`warning: ${warning}\n`);
  return write(toSource(draft), options);
}

function runSolve(file: string, options: Options): number {
  const draft = draftFromGrid(Grid.parse(read(file)));
  process.stderr.write(`${draft.shafts} shafts and ${draft.treadles} treadles, pressing one at a time.\n`);
  return write(toSource(draft), options);
}

// Files and options

function read(file: string): string {
  try {
    return readFileSync(file === "-" ? 0 : file, "utf8");
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    const reason = code === "ENOENT" ? "it does not exist" : code === "EISDIR" ? "it is a folder" : (error as Error).message;
    throw new UsageError(`cannot read ${nameOf(file)}: ${reason}`);
  }
}

/** Compiles a file, and stops here if it has errors. */
function load(file: string): Draft {
  const source = read(file);
  const { draft, diagnostics } = compile(source);
  for (const diagnostic of diagnostics) process.stderr.write(`${formatDiagnostic(diagnostic, source, nameOf(file))}\n\n`);
  if (!draft) throw new Reported();
  return draft;
}

/** Thrown when the trouble has already been explained. */
class Reported extends Error {}

function write(text: string, options: Options): number {
  if (options.output === undefined) {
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

function viewOptions(options: Options) {
  const number = (name: "ends" | "picks"): number | undefined => {
    const text = options[name];
    if (text === undefined) return undefined;
    if (!/^[1-9]\d{0,3}$/.test(text)) throw new UsageError(`--${name} needs a number from 1 to 1000, not "${text}"`);
    return Number(text);
  };
  const ends = number("ends");
  const picks = number("picks");
  return {
    ...(ends === undefined ? {} : { ends }),
    ...(picks === undefined ? {} : { picks }),
    firstEnd: options.left ? "left" : "right",
    firstPick: options.up ? "bottom" : "top",
  } as const;
}

const nameOf = (file: string): string => (file === "-" ? "standard input" : basename(file));

function version(): string {
  return (JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }).version;
}

// A reader such as `head` can close the pipe before everything is written, and that is not an error.
process.stdout.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code !== "EPIPE") throw error;
});

try {
  process.exitCode = main(process.argv.slice(2));
} catch (error) {
  process.exitCode = 2;
  if (error instanceof UsageError) process.stderr.write(`heddle: ${error.message}\nRun heddle --help to see what it can do.\n`);
  else if (error instanceof WifError || error instanceof GridError) process.stderr.write(`heddle: ${error.message}\n`);
  else if (!(error instanceof Reported)) throw error;
}
