import { clothSize, colourCounts, cycle, liftPlan, pickRepeat, type Colour, type Draft, type NumberSet } from "../core/draft.ts";
import { check } from "../core/checks.ts";
import { lcm } from "../core/math.ts";
import { leadingRepeat, wholeRepeat } from "../core/repeat.ts";
import { bitsOf } from "../core/solve.ts";
import { colourText } from "../lang/emit.ts";

/** Writes the instructions for weaving a draft, in Markdown, in the order the work is done. */
export function writeSteps(draft: Draft): string {
  const { ends, picks } = clothSize(draft);
  const { problems, tabby } = check(draft);
  const out: string[] = [`# ${draft.title || "Weaving instructions"}`, ""];

  const loom = draft.lift.kind === "treadles" ? `${count(draft.shafts, "shaft")} and ${count(draft.treadles, "treadle")}` : count(draft.shafts, "shaft");
  out.push(`${count(ends, "end")} by ${count(picks, "pick")}, on ${loom} with a ${draft.shed} shed.`);
  const unset = (["ends", "picks"] as const).filter((word) => draft[word] === undefined).map((word) => `\`${word}\``);
  if (unset.length > 0) {
    out.push("", `This is only as big as it takes to show the pattern. Add ${unset.join(" and ")} to the draft to choose the size of the cloth.`);
  }
  for (const note of draft.notes) out.push("", note);

  if (problems.length > 0) {
    out.push("", "## Before you start", "");
    for (const { message, help } of problems) out.push(`- **${capital(message)}.** ${capital(help)}.`);
  }

  out.push("", "## 1. Wind the warp", "");
  out.push(...colourTotals(draft.warp, ends, "end"));
  if (new Set(draft.warp).size > 1) out.push("", "In order, starting from end 1:", "", ...colourOrder(draft.warp, ends));

  out.push("", "## 2. Thread the heddles", "");
  const heddles = heddleCounts(draft, ends);
  out.push("| Shaft | Heddles |", "| ---: | ---: |");
  for (let shaft = 1; shaft <= draft.shafts; shaft++) out.push(`| ${shaft} | ${heddles.get(shaft) ?? 0} |`);
  out.push("", "The shaft for each end, starting from end 1 at the right:", "");
  const threading = draft.threading.map((set) => setText(set));
  out.push(...repeated(threading, ends, (steps) => inRows(steps), "end"));

  let step = 3;
  if (draft.lift.kind === "treadles") {
    out.push("", `## ${step++}. Tie up the treadles`, "", "| Treadle | Shafts |", "| ---: | --- |");
    draft.lift.tieup.forEach((shafts, i) => out.push(`| ${i + 1} | ${shafts.length > 0 ? list(shafts) : "none"} |`));
  }

  out.push("", `## ${step}. Weave`, "");
  out.push(...colourTotals(draft.weft, picks, "pick"), "");
  if (tabby) {
    const verb = draft.shed === "rising" ? "raise" : "lower";
    out.push(`For a plain weave hem, ${verb} ${shaftNames(tabby[0])}, then ${shaftNames(tabby[1])}, and repeat. ${hemTreadles(draft, tabby)}`.trim(), "");
  }
  out.push(...picksInOrder(draft, picks));
  return `${out.join("\n")}\n`;
}

/** Says which treadles weave the hem, since a tie-up for the pattern often has none that do. */
function hemTreadles({ lift }: Draft, tabby: readonly [NumberSet, NumberSet]): string {
  if (lift.kind === "plan") return "";
  const [first, second] = tabby.map((shafts) => treadlesFor(shafts, lift.tieup));
  if (first && second) {
    const isSimple = first.length === 1 && second.length === 1;
    return isSimple ? `Those are treadles ${first[0]} and ${second[0]}.` : `For that, press ${first.join(" and ")}, then ${second.join(" and ")}.`;
  }
  const found = first ?? second;
  return found
    ? `Pressing ${found.join(" and ")} does the ${first ? "first" : "second"} of these, but the other takes one more treadle, or a change to the tie-up.`
    : "The treadles are not tied for this, so it takes two more, or a change to the tie-up.";
}

/** One treadle that moves exactly these shafts, or else two. */
function treadlesFor(shafts: NumberSet, tieup: readonly NumberSet[]): readonly number[] | undefined {
  const target = bitsOf(shafts);
  const useful = tieup.flatMap((tied, i) => {
    const bits = bitsOf(tied);
    return bits !== 0n && (bits & ~target) === 0n ? [{ bits, treadle: i + 1 }] : [];
  });
  const one = useful.find(({ bits }) => bits === target);
  if (one) return [one.treadle];
  for (const [i, a] of useful.entries()) {
    const b = useful.slice(i + 1).find(({ bits }) => (a.bits | bits) === target);
    if (b) return [a.treadle, b.treadle];
  }
  return undefined;
}

function picksInOrder(draft: Draft, picks: number): string[] {
  const { lift } = draft;
  const lifts = liftPlan(draft);
  const size = Math.min(picks, lcm(pickRepeat(draft), draft.weft.length));
  const hasColours = new Set(draft.weft).size > 1;
  const rows = Array.from({ length: size }, (_, p) => {
    const colour = hasColours ? ` ${colourText(cycle(draft.weft, p))} |` : "";
    const shafts = cycle(lifts, p);
    const moved = ` ${shafts.length > 0 ? list(shafts) : "none"} |`;
    if (lift.kind === "plan") return `${moved}${colour}`;
    const pressed = cycle(lift.treadling, p);
    return ` ${pressed.length > 0 ? pressed.join(" and ") : "none"} |${moved}${colour}`;
  });
  const verb = draft.shed === "rising" ? "Raises" : "Lowers";
  const columns = [...(lift.kind === "treadles" ? ["Press", verb] : [verb.slice(0, -1)]), ...(hasColours ? ["Colour"] : [])];
  const heading = [`| Pick | ${columns.join(" | ")} |`, `| ---: |${" --- |".repeat(columns.length)}`];
  return repeated(rows, picks, (steps, from) => [...heading, ...steps.map((row, i) => `| ${from + i + 1} |${row}`)], "pick");
}

/**
 * Says each repeated thing once: the repeat, how many times to do it, and
 * whatever is left over at the end.
 */
function repeated(
  steps: readonly string[],
  total: number,
  show: (steps: readonly string[], from: number) => string[],
  noun: "end" | "pick",
): string[] {
  const all = steps.slice(0, total);
  const size = total > steps.length ? wholeRepeat(steps) : leadingRepeat(all);
  const group = all.slice(0, size);
  const times = Math.floor(total / size);
  const left = total % size;
  if (times <= 1 && left === 0) return show(group, 0);
  if (times <= 1) return show(Array.from({ length: total }, (_, i) => cycle(group, i)), 0);
  const verb = noun === "end" ? "Thread" : "Weave";
  const lines = [`${verb} these ${count(size, noun)} ${times} times:`, "", ...show(group, 0)];
  if (left > 0) lines.push("", `Then the first ${left === 1 ? noun : count(left, noun)} of them once more.`);
  return lines;
}

function colourTotals(colours: readonly Colour[], total: number, noun: string): string[] {
  return [...colourCounts(colours, total)].map(([colour, n]) => `- ${colourText(colour)}: ${count(n, noun)}`);
}

/** The colours in order as `4 indigo, 2 cream`, with a repeat said once. */
function colourOrder(colours: readonly Colour[], total: number): string[] {
  const stripes = (from: readonly Colour[]): string => {
    const runs: { colour: Colour; length: number }[] = [];
    for (const colour of from) {
      const last = runs.at(-1);
      if (last?.colour === colour) last.length++;
      else runs.push({ colour, length: 1 });
    }
    return runs.map(({ colour, length }) => `${length} ${colourText(colour)}`).join(", ");
  };
  const size = wholeRepeat(colours);
  const times = Math.floor(total / size);
  const left = total % size;
  const group = colours.slice(0, size);
  if (times <= 1) return [`- ${stripes(Array.from({ length: total }, (_, i) => cycle(colours, i)))}`];
  const lines = [`- ${times} times: ${stripes(group)}`];
  if (left > 0) lines.push(`- then: ${stripes(group.slice(0, left))}`);
  return lines;
}

function heddleCounts(draft: Draft, ends: number): Map<number, number> {
  const counts = new Map<number, number>();
  for (let e = 0; e < ends; e++) {
    for (const shaft of cycle(draft.threading, e)) counts.set(shaft, (counts.get(shaft) ?? 0) + 1);
  }
  return counts;
}

function setText(set: NumberSet): string {
  return set.length === 0 ? "none" : set.join("+");
}

/** Groups steps in fours, which are easy to count and check, with five groups to a line. */
function inRows(steps: readonly string[]): string[] {
  const GROUP = 4;
  const ROW = GROUP * 5;
  const rows: string[] = [];
  for (let from = 0; from < steps.length; from += ROW) {
    const row = steps.slice(from, from + ROW);
    const groups = Array.from({ length: Math.ceil(row.length / GROUP) }, (_, i) => row.slice(i * GROUP, (i + 1) * GROUP).join(" "));
    const place = steps.length > ROW ? `ends ${from + 1} to ${from + row.length}: ` : "";
    rows.push(`- ${place}\`${groups.join(" · ")}\``);
  }
  return rows;
}

const list = (numbers: readonly number[]): string => numbers.join(", ");
const capital = (text: string): string => text[0]!.toUpperCase() + text.slice(1);

export function shaftNames(shafts: readonly number[]): string {
  if (shafts.length === 1) return `shaft ${shafts[0]}`;
  return `shafts ${list(shafts.slice(0, -1))} and ${shafts.at(-1)}`;
}

function count(n: number, noun: string): string {
  return `${n.toLocaleString("en-US")} ${noun}${n === 1 ? "" : "s"}`;
}
