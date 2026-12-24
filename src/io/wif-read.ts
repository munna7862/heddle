import { DEFAULT_WARP, DEFAULT_WEFT, numberSet, type Colour, type Draft, type NumberSet } from "../core/draft.ts";
import { MAX_NUMBER, MAX_STEPS, whyTooBig } from "../core/limits.ts";
import { leadingRepeat } from "../core/repeat.ts";

export class WifError extends Error {
  override name = "WifError";
}

/** The text of a file. Older Windows programs write accents in a character set of their own. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export interface WifResult {
  readonly draft: Draft;
  /** Things in the file that were odd but did not stop it from being read. */
  readonly warnings: readonly string[];
}

/**
 * Reads a WIF file.
 *
 * Files in the wild leave out sections, mix up cases and list threads that are
 * not there, so this only gives up when there is no draft to be found.
 */
export function readWif(text: string): WifResult {
  const file = new WifFile(text);
  const warnings = file.warnings;
  if (file.sections.size === 0) throw new WifError("this is not a WIF file: it has no [SECTION] headings");

  const threads = (section: "WARP" | "WEFT", fallback: readonly string[]): number => {
    const stated = file.number(section, "Threads");
    if (stated !== undefined && stated >= 1) return withinLimit(stated, `[${section}] Threads`, MAX_STEPS);
    const highest = Math.max(0, ...fallback.map((name) => file.highestKey(name)));
    if (highest === 0) throw new WifError(`the file does not say how many threads the ${section.toLowerCase()} has`);
    warnings.push(`[${section}] does not give the number of threads, so ${highest} is taken from the threads listed`);
    return withinLimit(highest, `[${section}] threads`, MAX_STEPS);
  };

  if (!file.sections.has("threading")) throw new WifError("the file has no [THREADING] section");
  const ends = threads("WARP", ["THREADING"]);
  const picks = threads("WEFT", ["TREADLING", "LIFTPLAN"]);
  const threading = file.sets("THREADING", ends);

  // Some programs write every heading, whether or not there is anything under it.
  const hasTreadling = file.highestKey("TREADLING") > 0 && file.highestKey("TIEUP") > 0;
  const hasPlan = file.highestKey("LIFTPLAN") > 0;
  if (!hasTreadling && !hasPlan) {
    throw new WifError("the file has neither a [TIEUP] with a [TREADLING] nor a [LIFTPLAN], so it says nothing about lifting");
  }
  let lift: Draft["lift"] | undefined;
  if (hasTreadling) {
    const treadling = file.sets("TREADLING", picks);
    const used = treadling.reduce((most, set) => Math.max(most, set.at(-1) ?? 0), 1);
    const stated = file.number("WEAVING", "Treadles") ?? 1;
    const count = withinLimit(Math.max(used, stated, file.highestKey("TIEUP")), "the number of treadles", MAX_NUMBER);
    const listed = file.values("TIEUP");
    const untied = treadling.flatMap((pressed) => pressed.filter((treadle) => !listed.has(treadle)))[0];
    if (untied !== undefined) warnings.push(`treadle ${untied} is pressed, but [TIEUP] does not say what it is tied to`);
    const tieup = file.sets("TIEUP", count);
    lift = { kind: "treadles", tieup, treadling: repeatOf(treadling, (set) => set.join()) };
    // A program can also fill the tables that it does not use with zeros.
    if (hasPlan && treadling.every((pressed) => pressed.every((treadle) => tieup[treadle - 1]!.length === 0))) {
      warnings.push("the [TIEUP] and [TREADLING] move no shafts, so the [LIFTPLAN] is used");
      lift = undefined;
    }
  }
  lift ??= { kind: "plan", plan: repeatOf(file.sets("LIFTPLAN", picks), (set) => set.join()) };

  const moving = lift.kind === "plan" ? lift.plan : lift.tieup;
  const highestShaft = [...threading, ...moving].reduce((most, set) => Math.max(most, set.at(-1) ?? 0), 1);
  const shafts = file.number("WEAVING", "Shafts") ?? highestShaft;
  if (shafts < highestShaft) warnings.push(`the file says ${shafts} shafts but uses shaft ${highestShaft}`);

  const palette = file.palette();
  const colours = (section: "WARP" | "WEFT", count: number, usual: Colour): Colour[] => {
    const named = file.text(section, "Color");
    const byDefault = palette.get(file.number(section, "Color") ?? 0);
    const listed = file.values(`${section} COLORS`);
    let missing = 0;
    const all = Array.from({ length: count }, (_, i) => {
      const entry = listed.get(i + 1);
      const own = entry && palette.get(toWhole(entry.value.split(",")[0]!) ?? 0);
      // A file that has no colours at all is a plain draft, and nothing is wrong with it.
      if (!own && (entry?.value || (!byDefault && (named || palette.size > 0)))) missing++;
      return own ?? byDefault ?? usual;
    });
    if (missing > 0) {
      const [thread, verb] = missing === 1 ? ["thread", "has"] : ["threads", "have"];
      const instead = byDefault ? "the file's own default" : `Heddle's usual ${usual}`;
      warnings.push(`${missing} ${section.toLowerCase()} ${thread} ${verb} no colour from the [COLOR TABLE], so ${instead} is used`);
    }
    return repeatOf(all, (colour) => colour);
  };

  // The format says that a missing true-or-false value means false. A sinking shed is the rarer kind by far,
  // though, so a file that says nothing is more likely to have forgotten it, and the weaver is told.
  const rising = file.boolean("WEAVING", "Rising Shed");
  if (rising === undefined) warnings.push("the file does not say whether shafts rise or sink, so a rising shed is assumed");

  const notes = [...file.values("NOTES", 0)].sort(([a], [b]) => a - b).map(([, { value }]) => value.trim());
  const draft: Draft = {
    title: file.text("TEXT", "Title"),
    notes: notes.filter((note) => note !== ""),
    shafts: withinLimit(Math.max(shafts, highestShaft), "the number of shafts", MAX_NUMBER),
    treadles: lift.kind === "treadles" ? lift.tieup.length : 0,
    shed: rising === false ? "sinking" : "rising",
    threading: repeatOf(threading, (set) => set.join()),
    lift,
    warp: colours("WARP", ends, DEFAULT_WARP),
    weft: colours("WEFT", picks, DEFAULT_WEFT),
    ends,
    picks,
  };
  const tooBig = whyTooBig(draft);
  if (tooBig) throw new WifError(tooBig.message);
  const MOST = 20;
  if (warnings.length > MOST) warnings.splice(MOST, Infinity, `and ${warnings.length - MOST} more like these`);
  return { draft, warnings };
}

/**
 * The part of a list that repeats, since a WIF file spells out every thread of
 * the cloth. Something seen less than twice in full is not taken for a repeat.
 */
function repeatOf<T>(items: readonly T[], key: (item: T) => string): T[] {
  const size = leadingRepeat(items.map(key));
  return size * 2 <= items.length ? items.slice(0, size) : [...items];
}

function withinLimit(value: number, what: string, most: number): number {
  if (value <= most) return value;
  throw new WifError(`${what} is ${value.toLocaleString("en-US")}, and the most is ${most.toLocaleString("en-US")}`);
}

/** A whole number, or nothing. A comment may follow it. */
function toWhole(text: string): number | undefined {
  const digits = /^\s*(\d{1,9})(?:\.0*)?\s*(?:;.*)?$/.exec(text)?.[1];
  return digits === undefined ? undefined : Number(digits);
}

interface Entry {
  readonly value: string;
  readonly line: number;
}

/** The sections of a WIF file, which is laid out like a Windows settings file. */
class WifFile {
  /** Section and key names are in lower case, since the format ignores case. */
  readonly sections = new Map<string, Map<string, Entry>>();
  readonly warnings: string[] = [];

  constructor(text: string) {
    let section: Map<string, Entry> | undefined;
    for (const [index, raw] of text.replace(/^\ufeff/, "").split(/\r\n|\r|\n/).entries()) {
      const line = raw.trim();
      if (line === "" || line.startsWith(";")) continue;
      const heading = /^\[([^\]]+)\]/.exec(line)?.[1]?.trim().toLowerCase();
      if (heading !== undefined) {
        section = this.sections.get(heading) ?? new Map<string, Entry>();
        this.sections.set(heading, section);
        continue;
      }
      const equals = line.indexOf("=");
      if (!section || equals === -1) continue;
      const key = line.slice(0, equals).trim().toLowerCase();
      if (section.has(key)) this.warnings.push(`line ${index + 1} repeats "${line.slice(0, equals).trim()}"; the first one is used`);
      else section.set(key, { value: line.slice(equals + 1).trim(), line: index + 1 });
    }
  }

  text(section: string, key: string): string {
    return this.#entry(section, key)?.value ?? "";
  }

  number(section: string, key: string): number | undefined {
    const entry = this.#entry(section, key);
    // Some keys carry extra values after the first, such as a colour after its number.
    return entry && toWhole(entry.value.split(",")[0]!);
  }

  boolean(section: string, key: string): boolean | undefined {
    const word = this.#entry(section, key)?.value.split(";")[0]!.trim().toLowerCase();
    if (word === undefined || word === "") return undefined;
    return ["true", "on", "yes", "1"].includes(word);
  }

  /** The entries of a section that are numbered, by number. PyWeaving numbers its notes from 0. */
  values(section: string, first = 1): Map<number, Entry> {
    const found = new Map<number, Entry>();
    for (const [key, entry] of this.sections.get(section.toLowerCase()) ?? []) {
      const number = toWhole(key);
      if (number !== undefined && number >= first) found.set(number, entry);
    }
    return found;
  }

  highestKey(section: string): number {
    return [...this.values(section).keys()].reduce((a, b) => Math.max(a, b), 0);
  }

  /** A numbered section whose entries are lists of shafts or treadles. Missing ones are empty. */
  sets(section: string, count: number): NumberSet[] {
    const values = this.values(section);
    const sets = Array.from({ length: count }, (): NumberSet => []);
    let beyond = 0;
    for (const [number, { value, line }] of values) {
      const parts = value.split(";")[0]!.split(",").filter((part) => part.trim() !== "");
      const numbers = parts.map((part) => {
        const whole = toWhole(part);
        if (whole === undefined) throw new WifError(`line ${line}: "${part.trim()}" in [${section}] is not a number`);
        return withinLimit(whole, `line ${line}: a number in [${section}]`, MAX_NUMBER);
      });
      if (number > count) beyond++;
      else sets[number - 1] = numberSet(numbers);
    }
    if (beyond > 0) this.warnings.push(`[${section}] lists ${beyond} more than the ${count} it should, and they are left out`);
    return sets;
  }

  /** The colour table, scaled to the usual range of 0 to 255. */
  palette(): Map<number, Colour> {
    const range = this.text("COLOR PALETTE", "Range").split(";")[0]!.split(",").map(toWhole);
    let [low = 0, high = 255] = range;
    if (high <= low || (range.length === 1 && range[0] !== undefined)) {
      this.warnings.push("the colour range is not two rising numbers, so 0 to 255 is assumed");
      [low, high] = [0, 255];
    }
    const colours = new Map<number, Colour>();
    for (const [number, { value, line }] of this.values("COLOR TABLE")) {
      const parts = value.split(";")[0]!.split(",").map(toWhole);
      if (parts.length < 3 || parts.slice(0, 3).includes(undefined)) {
        this.warnings.push(`line ${line}: colour ${number} is not three numbers, so it is left out`);
        continue;
      }
      const scaled = parts.slice(0, 3).map((part) => {
        const share = (part! - low) / (high - low);
        return Math.round(Math.min(1, Math.max(0, share)) * 255);
      });
      colours.set(number, `#${scaled.map((part) => part.toString(16).padStart(2, "0")).join("")}`);
    }
    return colours;
  }

  #entry(section: string, key: string): Entry | undefined {
    return this.sections.get(section.toLowerCase())?.get(key.toLowerCase());
  }
}
