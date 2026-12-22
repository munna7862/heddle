import { cycle, pickRepeat, type Colour, type Draft, type NumberSet } from "../core/draft.ts";
import { runs } from "../core/floats.ts";
import { lcm } from "../core/math.ts";
import { weave } from "../core/weave.ts";
import { clothWindow, windowOf, type ViewOptions, type Window } from "./view.ts";

export interface SvgOptions extends ViewOptions {
  /** Width of one thread in the picture. */
  readonly cell?: number;
}

const INK = "#20242c";
const GRID_LINE = "#c9cdd4";
const HEAVY_LINE = "#8a909b";
const PAPER = "#ffffff";

/**
 * Draws the draft the way books print it: threading on top, tie-up in the
 * corner, treadling down the side, and the drawdown in the middle.
 */
export function drawDraft(draft: Draft, options: SvgOptions = {}): string {
  const cell = options.cell ?? 12;
  const view = windowOf(draft, options, 24);
  const grid = weave(draft, view.picks, view.ends);
  const { lift } = draft;
  const sideWidth = lift.kind === "treadles" ? draft.treadles : draft.shafts;
  const gap = 1;
  const bar = 1;

  // Everything is placed in cells and scaled at the end.
  const threadingTop = bar + gap / 2;
  const clothTop = threadingTop + draft.shafts + gap;
  const sideLeft = view.ends + gap;
  const weftLeft = sideLeft + sideWidth + gap / 2;
  const width = weftLeft + bar;
  const height = clothTop + view.picks;

  // Shaft 1 is the lowest row of the threading, nearest to the weaver.
  const shaftRow = (shaft: number): number => threadingTop + draft.shafts - shaft;
  const filled = new Path();
  for (let column = 0; column < view.ends; column++) {
    for (const shaft of cycle(draft.threading, view.endAt(column))) filled.square(column, shaftRow(shaft));
    for (let row = 0; row < view.picks; row++) {
      if (grid.warpUp(view.pickAt(row), view.endAt(column))) filled.square(column, clothTop + row);
    }
  }
  if (lift.kind === "treadles") {
    lift.tieup.forEach((shafts, treadle) => shafts.forEach((shaft) => filled.square(sideLeft + treadle, shaftRow(shaft))));
  }
  const side: readonly NumberSet[] = lift.kind === "treadles" ? lift.treadling : lift.plan;
  for (let row = 0; row < view.picks; row++) {
    for (const number of cycle(side, view.pickAt(row))) filled.square(sideLeft + number - 1, clothTop + row);
  }

  // Heavy lines show where each repeat ends.
  const repeatEnds = lcm(draft.threading.length, draft.warp.length);
  const repeatPicks = lcm(pickRepeat(draft), draft.weft.length);
  const acrossAt = (line: number): boolean => (options.firstEnd === "left" ? line : view.ends - line) % repeatEnds === 0;
  const alongAt = (line: number): boolean => (options.firstPick === "bottom" ? view.picks - line : line) % repeatPicks === 0;
  const never = (): boolean => false;
  const lines = [
    gridLines(0, threadingTop, view.ends, draft.shafts, acrossAt, never),
    gridLines(0, clothTop, view.ends, view.picks, acrossAt, alongAt),
    gridLines(sideLeft, clothTop, sideWidth, view.picks, never, alongAt),
    ...(lift.kind === "treadles" ? [gridLines(sideLeft, threadingTop, sideWidth, draft.shafts, never, never)] : []),
  ];
  const body = [
    `<rect x="-1" y="-1" width="${width + 2}" height="${height + 2}" fill="${PAPER}"/>`,
    ...colourBars(draft, view, clothTop, weftLeft),
    `<path fill="none" stroke="${GRID_LINE}" stroke-width="0.06" d="${lines.map((l) => l.light).join("")}"/>`,
    `<path fill="${INK}" d="${filled}"/>`,
    `<path fill="none" stroke="${HEAVY_LINE}" stroke-width="0.1" d="${lines.map((l) => l.heavy).join("")}"/>`,
  ];
  return svg(draft, "Draft", { left: -1, top: -1, width: width + 2, height: height + 2, cell }, body, view);
}

/** Draws the woven cloth in its own colours, seen from the front or the back, with the first pick at the bottom. */
export function drawCloth(draft: Draft, options: SvgOptions & { side?: "face" | "back" } = {}): string {
  const cell = options.cell ?? 10;
  const isBack = options.side === "back";
  // Turning the cloth over swaps left and right along with what is on top.
  const seen = isBack ? ({ ...options, firstEnd: options.firstEnd === "left" ? "right" : "left" } as const) : options;
  const view = clothWindow(draft, seen);
  const grid = weave(draft, view.picks, view.ends);
  const warpShows = (row: number, column: number): boolean =>
    grid.warpUp(view.pickAt(row), view.endAt(column)) !== isBack;

  const warp = new Threads();
  const weft = new Threads();
  for (let column = 0; column < view.ends; column++) {
    const colour = cycle(draft.warp, view.endAt(column));
    for (const run of runs(view.picks, (row) => warpShows(row, column), false)) {
      if (run.value) warp.add(colour, column, run.start, 1, run.length);
    }
  }
  for (let row = 0; row < view.picks; row++) {
    const colour = cycle(draft.weft, view.pickAt(row));
    for (const run of runs(view.ends, (column) => warpShows(row, column), false)) {
      if (!run.value) weft.add(colour, run.start, row, run.length, 1);
    }
  }
  const body = [`<rect width="${view.ends}" height="${view.picks}" fill="${INK}"/>`, ...weft.draw("across"), ...warp.draw("along")];
  const name = isBack ? "Back of the cloth" : "Cloth";
  return svg(draft, name, { left: 0, top: 0, width: view.ends, height: view.picks, cell }, body, view);
}

/** Threads lying on top of the cloth, gathered by colour. Each is a dark edge, a body and a lit ridge. */
class Threads {
  readonly #byColour = new Map<Colour, [number, number, number, number][]>();

  add(colour: Colour, x: number, y: number, width: number, height: number): void {
    const list = this.#byColour.get(colour) ?? [];
    list.push([x, y, width, height]);
    this.#byColour.set(colour, list);
  }

  draw(direction: "across" | "along"): string[] {
    return [...this.#byColour].flatMap(([colour, floats]) => {
      // Thick lines take less than half the room of rectangles, and a cloth has thousands.
      const line = (shade: Colour, thickness: number, gap: number): string => {
        const data = floats.map(([x, y, width, height]) =>
          direction === "along"
            ? `M${round(x + 0.5)} ${round(y + gap)}v${round(height - gap * 2)}`
            : `M${round(x + gap)} ${round(y + 0.5)}h${round(width - gap * 2)}`,
        );
        return `<path stroke="${shade}" stroke-width="${round(thickness)}" d="${data.join("")}"/>`;
      };
      return [
        line(mix(colour, "#000000", 0.38), 0.92, 0.02),
        line(colour, 0.72, 0.08),
        line(mix(colour, "#ffffff", 0.22), 0.32, 0.2),
      ];
    });
  }
}

function colourBars(draft: Draft, view: Window, clothTop: number, weftLeft: number): string[] {
  const bars = new Map<Colour, Path>();
  const barFor = (colour: Colour): Path => {
    const path = bars.get(colour) ?? new Path();
    bars.set(colour, path);
    return path;
  };
  for (let column = 0; column < view.ends; column++) barFor(cycle(draft.warp, view.endAt(column))).rect(column, 0, 1, 1);
  for (let row = 0; row < view.picks; row++) {
    barFor(cycle(draft.weft, view.pickAt(row))).rect(weftLeft, clothTop + row, 1, 1);
  }
  const outline = `M0 0h${view.ends}v1h${-view.ends}zM${round(weftLeft)} ${round(clothTop)}h1v${view.picks}h-1z`;
  return [
    ...[...bars].map(([colour, path]) => `<path fill="${colour}" d="${path}"/>`),
    `<path fill="none" stroke="${HEAVY_LINE}" stroke-width="0.1" d="${outline}"/>`,
  ];
}

/** The lines of a squared area: light ones between cells, and heavy ones around the edge and wherever asked. */
function gridLines(
  x: number,
  y: number,
  columns: number,
  rows: number,
  isHeavyColumn: (line: number) => boolean,
  isHeavyRow: (line: number) => boolean,
): { light: string; heavy: string } {
  let light = "";
  let heavy = "";
  for (let i = 0; i <= columns; i++) {
    const line = `M${round(x + i)} ${round(y)}v${rows}`;
    if (i === 0 || i === columns || isHeavyColumn(i)) heavy += line;
    else light += line;
  }
  for (let i = 0; i <= rows; i++) {
    const line = `M${round(x)} ${round(y + i)}h${columns}`;
    if (i === 0 || i === rows || isHeavyRow(i)) heavy += line;
    else light += line;
  }
  return { light, heavy };
}

/** A path made of rectangles. One path of a thousand squares is far smaller than a thousand elements. */
class Path {
  #data = "";

  rect(x: number, y: number, width: number, height: number): void {
    this.#data += `M${round(x)} ${round(y)}h${round(width)}v${round(height)}h${round(-width)}z`;
  }

  /** A filled square of the draft, a little smaller than its cell. */
  square(x: number, y: number): void {
    this.rect(x + 0.08, y + 0.08, 0.84, 0.84);
  }

  toString(): string {
    return this.#data;
  }
}

interface Frame {
  left: number;
  top: number;
  width: number;
  height: number;
  /** The size of one thread in pixels. */
  cell: number;
}

function svg(draft: Draft, kind: string, frame: Frame, body: readonly string[], view: Window): string {
  const { left, top, width, height, cell } = frame;
  const title = `${kind}${draft.title ? ` of ${draft.title}` : ""}, ${view.ends} ends by ${view.picks} picks`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${left} ${top} ${round(width)} ${round(height)}" width="${round(width * cell)}" height="${round(height * cell)}" role="img">`,
    `<title>${escapeXml(title)}</title>`,
    ...body,
    "</svg>",
    "",
  ].join("\n");
}

/** A number to two decimal places, without the zero before the point. */
function round(n: number): string {
  return String(Math.round(n * 100) / 100).replace(/^(-?)0\./, "$1.");
}

/** One colour moved part of the way towards another. */
function mix(colour: Colour, towards: Colour, share: number): Colour {
  const part = (at: number): string => {
    const from = parseInt(colour.slice(at, at + 2), 16);
    const to = parseInt(towards.slice(at, at + 2), 16);
    return Math.round(from + (to - from) * share).toString(16).padStart(2, "0");
  };
  return `#${part(1)}${part(3)}${part(5)}`;
}

/** Makes text safe to put in XML, leaving out the few characters that XML cannot hold at all. */
export function escapeXml(text: string): string {
  return escapeHtml(text.replace(/[^\t\n\r\x20-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, ""));
}

/** Makes text safe to put in HTML, without leaving anything out. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
