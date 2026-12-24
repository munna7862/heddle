import { clothSize, cycle, type Colour, type Draft, type NumberSet } from "../core/draft.ts";

/**
 * Writes a draft as a WIF 1.1 file, the format most weaving software shares.
 *
 * WIF has no way to say that something repeats, so it lists every thread of the
 * whole cloth.
 */
export function writeWif(draft: Draft): string {
  const { ends, picks } = clothSize(draft);
  const { lift } = draft;
  const palette = [...new Set([...draft.warp, ...draft.weft])];
  const numberOf = (colour: Colour): number => palette.indexOf(colour) + 1;

  const sections = new Map<string, string[]>();
  sections.set("TEXT", draft.title ? [`Title=${oneLine(draft.title)}`] : []);
  sections.set("NOTES", draft.notes.map((note, i) => `${i + 1}=${oneLine(note)}`));
  sections.set("WEAVING", [
    `Shafts=${draft.shafts}`,
    // The format wants at least one treadle even when a lift plan makes them pointless.
    `Treadles=${lift.kind === "treadles" ? draft.treadles : draft.shafts}`,
    `Rising Shed=${draft.shed === "rising"}`,
  ]);
  // Units only mean something beside a thread spacing, which a draft does not have, but PyWeaving refuses files without them.
  sections.set("WARP", [`Threads=${ends}`, `Color=${numberOf(draft.warp[0]!)}`, "Units=centimeters"]);
  sections.set("WEFT", [`Threads=${picks}`, `Color=${numberOf(draft.weft[0]!)}`, "Units=centimeters"]);
  sections.set("COLOR PALETTE", [`Entries=${palette.length}`, "Range=0,255"]);
  sections.set("COLOR TABLE", palette.map((colour, i) => `${i + 1}=${rgb(colour)}`));
  sections.set("THREADING", numbered(ends, (e) => setText(cycle(draft.threading, e))));
  if (lift.kind === "treadles") {
    sections.set("TIEUP", numbered(lift.tieup.length, (t) => setText(lift.tieup[t]!)));
    sections.set("TREADLING", numbered(picks, (p) => setText(cycle(lift.treadling, p))));
  } else {
    sections.set("LIFTPLAN", numbered(picks, (p) => setText(cycle(lift.plan, p))));
  }
  // Threads of the default colour can be left out, so a one-colour warp needs no list.
  sections.set("WARP COLORS", draft.warp.length > 1 ? numbered(ends, (e) => String(numberOf(cycle(draft.warp, e)))) : []);
  sections.set("WEFT COLORS", draft.weft.length > 1 ? numbered(picks, (p) => String(numberOf(cycle(draft.weft, p)))) : []);

  const present = [...sections].filter(([, lines]) => lines.length > 0);
  const lines = [
    "[WIF]",
    "Version=1.1",
    "Date=April 20, 1997",
    "Developers=wif@mhsoft.com",
    "Source Program=Heddle",
    "",
    "[CONTENTS]",
    ...present.map(([name]) => `${name}=true`),
  ];
  for (const [name, body] of present) lines.push("", `[${name}]`, ...body);
  // The format dates from Windows 3, and some programs still expect its line endings.
  return `${lines.join("\r\n")}\r\n`;
}

function numbered(count: number, value: (index: number) => string): string[] {
  return Array.from({ length: count }, (_, i) => `${i + 1}=${value(i)}`);
}

function setText(set: NumberSet): string {
  return set.length === 0 ? "0" : set.join(",");
}

function rgb(colour: Colour): string {
  return [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16)).join(",");
}

function oneLine(text: string): string {
  return text.replace(/[\p{Cc}\u2028\u2029]+/gu, " ").trim();
}
