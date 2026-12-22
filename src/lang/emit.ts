import { DEFAULT_WARP, DEFAULT_WEFT, type Colour, type Draft, type NumberSet } from "../core/draft.ts";
import { YARN_COLOURS } from "./colours.ts";

const LINE_WIDTH = 78;

/** Writes a draft as Heddle source. Compiling the result gives the same draft back. */
export function toSource(draft: Draft): string {
  const { lift } = draft;
  const lines: string[] = [];
  if (draft.title) lines.push(`draft ${quote(draft.title)}`);
  for (const note of draft.notes) lines.push(`note ${quote(note)}`);
  if (lines.length > 0) lines.push("");

  const used = [...draft.threading, ...(lift.kind === "plan" ? lift.plan : lift.tieup)];
  const highest = used.reduce((most, set) => Math.max(most, set.at(-1) ?? 0), 1);
  const settings: string[] = [];
  if (draft.shafts !== highest) settings.push(`shafts ${draft.shafts}`);
  if (draft.shed === "sinking") settings.push("shed sinking");
  if (draft.ends !== undefined) settings.push(`ends ${draft.ends}`);
  if (draft.picks !== undefined) settings.push(`picks ${draft.picks}`);
  if (draft.maxFloat !== undefined) settings.push(`maxfloat ${draft.maxFloat}`);
  if (settings.length > 0) lines.push(...settings, "");

  lines.push(statement("threading", draft.threading.map(setText)));
  if (lift.kind === "plan") {
    lines.push(statement("liftplan", lift.plan.map(setText)));
  } else {
    lines.push(statement("tieup", lift.tieup.map(setText)));
    lines.push(statement("treadling", lift.treadling.map(setText)));
  }

  const isDefault = (colours: readonly Colour[], usual: Colour): boolean => colours.length === 1 && colours[0] === usual;
  const coloured: string[] = [];
  if (!isDefault(draft.warp, DEFAULT_WARP)) coloured.push(statement("warp", draft.warp.map(colourText)));
  if (!isDefault(draft.weft, DEFAULT_WEFT)) coloured.push(statement("weft", draft.weft.map(colourText)));
  if (coloured.length > 0) lines.push("", ...coloured);
  return `${lines.join("\n")}\n`;
}

/** The colour's yarn name if it has one, or its digits. */
export function colourText(colour: Colour): string {
  return YARN_NAMES.get(colour) ?? colour;
}

const YARN_NAMES: ReadonlyMap<Colour, string> = new Map([...YARN_COLOURS].map(([name, colour]) => [colour, name]));

function setText(set: NumberSet): string {
  return set.length === 0 ? "0" : set.join("+");
}

/** Text has to stay on one line, so line breaks and other control characters become spaces. */
function quote(text: string): string {
  return `"${text.replace(/[\p{Cc}\u2028\u2029]+/gu, " ").replace(/["\\]/g, "\\$&")}"`;
}

/** `word: steps`, wrapped onto further lines that are indented to match. */
function statement(word: string, steps: readonly string[]): string {
  const start = `${word}: `.padEnd(11);
  const lines = [""];
  for (const piece of shorten(steps).split(" ")) {
    const line = lines.at(-1)!;
    if (line !== "" && start.length + line.length + 1 + piece.length > LINE_WIDTH) lines.push(piece);
    else lines[lines.length - 1] = line === "" ? piece : `${line} ${piece}`;
  }
  return start + lines.join(`\n${" ".repeat(start.length)}`);
}

/** The longest group of steps to look for a repeat of in the middle of a sequence. */
const LONGEST_GROUP = 64;

/**
 * Writes steps compactly, using runs, repeats and reflections: `1 2 3 4 3 2`
 * becomes `point(1..4)`. It takes the best saving at each place rather than
 * searching for the shortest text of all.
 */
export function shorten(steps: readonly string[]): string {
  const whole = wholeRepeat(steps);
  if (whole < steps.length) return `${bracketed(steps.slice(0, whole))} * ${steps.length / whole}`;
  const reflection = reflected(steps);
  if (reflection) return reflection;

  const pieces: string[] = [];
  let at = 0;
  while (at < steps.length) {
    const run = runLength(steps, at);
    const group = bestGroup(steps, at);
    if (group && group.size * (group.times - 1) >= run - 1) {
      pieces.push(`${bracketed(steps.slice(at, at + group.size))} * ${group.times}`);
      at += group.size * group.times;
    } else if (run >= 3) {
      pieces.push(`${steps[at]}..${steps[at + run - 1]}`);
      at += run;
    } else {
      pieces.push(steps[at]!);
      at++;
    }
  }
  return pieces.join(" ");
}

function bracketed(steps: readonly string[]): string {
  const text = shorten(steps);
  return text.includes(" ") ? `(${text})` : text;
}

/** The size of the smallest group that makes up all the steps by repeating. */
function wholeRepeat(steps: readonly string[]): number {
  const period = leadingRepeat(steps);
  return steps.length % period === 0 ? period : steps.length;
}

/**
 * The smallest number of steps after which a list starts again from the
 * beginning, even if it stops partway through. This is the failure function of
 * Knuth, Morris and Pratt, which looks at each step only a few times.
 */
export function leadingRepeat(items: readonly unknown[]): number {
  const matched = [0];
  for (let i = 1; i < items.length; i++) {
    let length = matched[i - 1]!;
    while (length > 0 && items[i] !== items[length]) length = matched[length - 1]!;
    matched.push(items[i] === items[length] ? length + 1 : 0);
  }
  return items.length - matched.at(-1)!;
}

/** Writes there-and-back steps with `point` or `mirror`, if that is what they are. */
function reflected(steps: readonly string[]): string | undefined {
  const n = steps.length;
  const half = Math.floor(n / 2) + 1;
  if (half < 4) return undefined;
  // `mirror` comes back to the first step, and `point` stops one short of it.
  const [name, size] = n % 2 === 1 ? ["mirror", n - 1] : ["point", n];
  for (let i = half; i < n; i++) if (steps[i] !== steps[size - i]) return undefined;
  return `${name}(${shorten(steps.slice(0, half))})`;
}

/** How many steps from here count up or down by one. */
function runLength(steps: readonly string[], at: number): number {
  const number = (index: number): number => {
    const text = steps[index];
    return text !== undefined && /^[1-9]\d*$/.test(text) ? Number(text) : NaN;
  };
  const direction = number(at + 1) - number(at);
  if (Math.abs(direction) !== 1) return 1;
  let length = 2;
  while (number(at + length) - number(at + length - 1) === direction) length++;
  return length;
}

/** The repeated group starting here that saves the most steps, if any is worth writing. */
function bestGroup(steps: readonly string[], at: number): { size: number; times: number } | undefined {
  let best: { size: number; times: number } | undefined;
  let bestSaving = 1;
  const largest = Math.min(LONGEST_GROUP, Math.floor((steps.length - at) / 2));
  for (let size = 1; size <= largest; size++) {
    let same = 0;
    while (at + size + same < steps.length && steps[at + same] === steps[at + size + same]) same++;
    const times = 1 + Math.floor(same / size);
    const saving = size * (times - 1);
    if (times > 1 && saving > bestSaving) {
      best = { size, times };
      bestSaving = saving;
    }
  }
  return best;
}

