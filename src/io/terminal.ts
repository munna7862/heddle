import { cycle, type Colour, type Draft } from "../core/draft.ts";
import { weave } from "../core/weave.ts";
import { clothWindow, windowOf, type ViewOptions } from "./view.ts";

/** Draws the draft with plain characters, laid out like the printed one. */
export function textDraft(draft: Draft, options: ViewOptions = {}): string {
  const view = windowOf(draft, options);
  const grid = weave(draft, view.picks, view.ends);
  const { lift } = draft;
  const mark = (isFilled: boolean): string => (isFilled ? "■ " : "· ");
  const row = (count: number, isFilled: (index: number) => boolean): string =>
    Array.from({ length: count }, (_, i) => mark(isFilled(i))).join("");

  const lines: string[] = [];
  for (let shaft = draft.shafts; shaft >= 1; shaft--) {
    const threading = row(view.ends, (column) => cycle(draft.threading, view.endAt(column)).includes(shaft));
    const tieup = lift.kind === "treadles" ? row(lift.tieup.length, (t) => lift.tieup[t]!.includes(shaft)) : "";
    lines.push(`${threading} ${tieup}`);
  }
  lines.push("");
  for (let i = 0; i < view.picks; i++) {
    const pick = view.pickAt(i);
    const cloth = row(view.ends, (column) => grid.warpUp(pick, view.endAt(column)));
    const side =
      lift.kind === "treadles"
        ? row(lift.tieup.length, (t) => cycle(lift.treadling, pick).includes(t + 1))
        : row(draft.shafts, (s) => cycle(lift.plan, pick).includes(s + 1));
    lines.push(`${cloth} ${side}`);
  }
  return `${lines.map((line) => line.trimEnd()).join("\n")}\n`;
}

/**
 * Draws the cloth in colour for a terminal. Each character is a half block, so
 * one line holds two picks and the crossings come out nearly square.
 */
export function colourCloth(draft: Draft, options: ViewOptions & { side?: "face" | "back" } = {}): string {
  const isBack = options.side === "back";
  // Turning the cloth over swaps left and right along with what is on top.
  const firstEnd = (options.firstEnd === "left") === isBack ? "right" : "left";
  const view = clothWindow(draft, { ...options, firstEnd });
  const grid = weave(draft, view.picks, view.ends);
  const colourAt = (row: number, column: number): Colour => {
    const pick = view.pickAt(row);
    const end = view.endAt(column);
    return grid.warpUp(pick, end) !== isBack ? cycle(draft.warp, end) : cycle(draft.weft, pick);
  };
  const code = (colour: Colour, kind: 38 | 48): string =>
    `\u001b[${kind};2;${[1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16)).join(";")}m`;

  let text = "";
  for (let row = 0; row < view.picks; row += 2) {
    for (let column = 0; column < view.ends; column++) {
      const lower = row + 1 < view.picks ? code(colourAt(row + 1, column), 48) : "";
      text += `${code(colourAt(row, column), 38)}${lower}▀`;
    }
    text += "\u001b[0m\n";
  }
  return text;
}
