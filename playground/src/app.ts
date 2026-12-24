import {
  check,
  clothSize,
  clothWindow,
  compile,
  describeFloat,
  describeTabby,
  draftFromGrid,
  drawCloth,
  drawDraft,
  liftPlan,
  positionAt,
  decodeText,
  readWif,
  Grid,
  reduceTreadles,
  repeats,
  toSource,
  weave,
  WifError,
  writeSteps,
  writeWif,
  type Diagnostic,
  type Draft,
  type Layer,
  type Report,
} from "../../src/index.ts";
import { cycle } from "../../src/core/draft.ts";
import { smallestRepeat } from "../../src/core/structure.ts";
import { shaftNames } from "../../src/io/steps.ts";
import { colourText } from "../../src/lang/emit.ts";
import { highlight } from "./highlight.ts";
import { colourLayers, describeColours } from "./layer-colours.ts";
import { renderMarkdown, renderReference } from "./markdown.ts";
import { LARGEST, Painting, SMALLEST } from "./painting.ts";

function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) throw new Error(`the page has no ${type.name} called ${id}`);
  return found;
}

const source = element("source", HTMLTextAreaElement);
const highlighted = element("highlight", HTMLPreElement);
const verdict = element("verdict", HTMLParagraphElement);
const messages = element("messages", HTMLUListElement);
const facts = element("facts", HTMLDListElement);
const picture = element("picture", HTMLDivElement);
const readout = element("readout", HTMLParagraphElement);
const extent = element("extent", HTMLSelectElement);
const steps = element("steps", HTMLElement);
const canvas = element("canvas", HTMLDivElement);

type Tab = "cloth" | "back" | "draft" | "steps" | "loom" | "paint" | "help";
const PANELS: Record<Tab, string> = {
  cloth: "panel-picture",
  back: "panel-picture",
  draft: "panel-picture",
  steps: "panel-steps",
  loom: "panel-loom",
  paint: "panel-paint",
  help: "panel-help",
};

/** A whole cloth can be enormous, and a picture of this many threads is as much as a browser likes. */
const LARGEST_PICTURE = 300;

const state = {
  /** The last draft that worked, which the pictures show even while there is a mistake. */
  draft: undefined as Draft | undefined,
  /** Its layers, from the top one down. */
  layers: [] as readonly Layer[],
  /** Whether what is written now is that draft. */
  isCurrent: false,
  tab: "cloth" as Tab,
  pick: 0,
  painting: Painting.blank(8, 8),
  /** Earlier paintings, for undoing. */
  painted: [] as Painting[],
  cursor: { pick: 0, end: 0 },
};

// Remembering

/** Browsers can refuse to store anything, such as for a page opened from a file. Then nothing is remembered. */
const memory = {
  read(key: string): string | null {
    try {
      return localStorage.getItem(`heddle.${key}`);
    } catch {
      return null;
    }
  },
  write(key: string, value: string): void {
    try {
      localStorage.setItem(`heddle.${key}`, value);
    } catch {
      // Nothing to be done, and nothing that needs saying.
    }
  },
};

// Compiling

/** The timer that waits for a pause in the typing. */
let waiting = 0;

function update(): void {
  clearTimeout(waiting);
  const text = source.value;
  const { draft, diagnostics } = compile(text);
  highlighted.innerHTML = highlight(text, diagnostics);
  matchScroll();

  const report = draft && check(draft);
  showVerdict(diagnostics, report);
  showMessages(diagnostics, report);
  facts.replaceChildren(...(draft && report ? describe(draft, report) : []));
  state.isCurrent = Boolean(draft);
  if (draft && report) {
    state.draft = draft;
    state.layers = report.layers;
    drawSelvedge(draft);
  }
  showTab();
}

function showVerdict(diagnostics: readonly Diagnostic[], report: Report | undefined): void {
  const errors = diagnostics.filter((d) => d.severity === "error").length;
  const isGood = report?.problems.length === 0;
  verdict.className = isGood ? "good" : "bad";
  if (!report) verdict.textContent = errors === 1 ? "One mistake to put right" : `${errors} mistakes to put right`;
  else if (!isGood) verdict.textContent = report.problems.length === 1 ? "One problem with this cloth" : `${report.problems.length} problems with this cloth`;
  else verdict.textContent = report.layers.length > 1 ? `${report.layers.length} cloths, as you asked` : "This cloth holds together";
}

function showMessages(diagnostics: readonly Diagnostic[], report: Report | undefined): void {
  const MOST = 12;
  const items = diagnostics.slice(0, MOST).map(({ severity, message, span, help }) => {
    const item = make("li", severity);
    const body = span ? make("button") : make("div");
    if (span && body instanceof HTMLButtonElement) {
      const { line, column } = positionAt(source.value, span.start);
      body.type = "button";
      body.append(make("span", "where", `line ${line}, column ${column}`), " ");
      body.addEventListener("click", () => {
        source.focus();
        source.setSelectionRange(span.start, span.end);
      });
    }
    body.append(...rich(message));
    if (help) body.append(withText(make("span", "help"), help));
    item.append(body);
    return item;
  });
  if (diagnostics.length > MOST) items.push(make("li", "", `And ${diagnostics.length - MOST} more.`));
  for (const { message, help } of report?.problems ?? []) {
    const item = withText(make("li", "problem"), `${message}.`);
    item.append(withText(make("span", "help"), `${help}.`));
    items.push(item);
  }
  messages.replaceChildren(...items);
}

function describe(draft: Draft, report: Report): HTMLElement[] {
  const list: [string, string][] = [["Loom", draft.lift.kind === "plan" ? `${draft.shafts} shafts, lift plan` : `${draft.shafts} shafts, ${draft.treadles} treadles`]];
  if (report.structure) list.push(["Structure", report.structure]);
  for (const [name, { ends, picks }] of repeats(report)) list.push([name, `${ends} ends by ${picks} picks`]);
  const longest = Object.values(report.longest).sort((a, b) => b.length - a.length)[0];
  if (longest) list.push(["Longest float", describeFloat(longest)]);
  list.push(["Face", `${Math.round(report.warpShare * 100)}% warp, ${100 - Math.round(report.warpShare * 100)}% weft`]);
  list.push(["Plain weave", describeTabby(report.tabby)]);
  return list.flatMap(([name, value]) => [make("dt", "", name), make("dd", "", value)]);
}

/** Weaves the strip along the top of the page out of the cloth being designed. */
function drawSelvedge(draft: Draft): void {
  const { ends, picks } = clothSize(draft);
  const strip = element("selvedge", HTMLDivElement);
  const svg = drawCloth(draft, { ends: Math.min(ends, 200), picks: Math.min(picks, 8), cell: 5 });
  strip.style.backgroundImage = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

// Tabs

function showTab(): void {
  const { tab, draft } = state;
  for (const button of document.querySelectorAll<HTMLButtonElement>("[role=tab]")) {
    const isChosen = button.dataset["tab"] === tab;
    button.setAttribute("aria-selected", String(isChosen));
    button.setAttribute("aria-controls", PANELS[button.dataset["tab"] as Tab]);
    button.tabIndex = isChosen ? 0 : -1;
  }
  document.body.dataset["view"] = tab;
  for (const id of new Set(Object.values(PANELS))) element(id, HTMLDivElement).hidden = id !== PANELS[tab];
  element("stale", HTMLDivElement).hidden = state.isCurrent || !draft || tab === "paint" || tab === "help";
  // Until something works, there is nothing for these to do.
  for (const id of ["pick-back", "pick-next", "pick-restart", "paint-copy"]) element(id, HTMLButtonElement).disabled = !draft;
  if (!draft) element("pick-count", HTMLParagraphElement).textContent = "There is no working draft to weave yet.";
  if (tab === "paint") return showPainting();
  if (!draft || tab === "help") return;
  if (tab === "steps") showSteps(draft);
  else if (tab === "loom") showPick(draft);
  else showPicture(draft, tab);
}

function chooseTab(tab: Tab): void {
  const strip = document.querySelector(".tabs")!;
  const before = strip.getBoundingClientRect().top;
  state.tab = tab;
  memory.write("tab", tab);
  showTab();
  // On a phone the text goes below the loom and comes back above the rest, so move along with the tabs.
  window.scrollBy(0, strip.getBoundingClientRect().top - before);
}

function showPicture(draft: Draft, view: "cloth" | "back" | "draft"): void {
  const options = extentOptions(draft);
  picture.className = view === "draft" ? "is-draft" : "";
  const canColour = view !== "draft" && state.layers.length > 1;
  const isColoured = canColour && element("layers", HTMLInputElement).checked;
  element("layers-choice", HTMLLabelElement).hidden = !canColour;
  const cloth = isColoured ? colourLayers(draft, state.layers) : draft;
  picture.innerHTML = view === "draft" ? drawDraft(draft, options) : drawCloth(cloth, { ...options, side: view === "back" ? "back" : "face" });
  readout.textContent = {
    cloth: isColoured ? "" : "Pick 1 is at the bottom, as on the loom. Point at the cloth to see which threads cross.",
    back: "The cloth turned over, so end 1 is on the left.",
    draft: "Read from the top right. The cloth itself grows upwards, so it is the mirror image of this.",
  }[view];
  if (isColoured) readout.textContent += ` ${describeColours(state.layers)}`;
  const { part } = clothWindow(draft, options);
  if (part) readout.textContent += ` This shows ${part}.`;
}

/** How much to show. A size that the weaver chose is never gone over. */
function extentOptions(draft: Draft): { ends: number; picks: number } {
  const cloth = clothSize(draft);
  const asked = extent.value === "whole" ? undefined : Number(extent.value);
  return {
    ends: Math.min(LARGEST_PICTURE, asked ?? cloth.ends, draft.ends ?? Infinity),
    picks: Math.min(LARGEST_PICTURE, asked ?? cloth.picks, draft.picks ?? Infinity),
  };
}

function showSteps(draft: Draft): void {
  const text = writeSteps(draft);
  const MOST = 400_000;
  const end = text.length > MOST ? text.lastIndexOf("\n", MOST) : text.length;
  steps.innerHTML = renderMarkdown(text.slice(0, end));
  if (end < text.length) steps.append(make("p", "", "The rest is too long to show here. Save the instructions to read them all."));
}

/** Names the threads under the pointer. */
function readCrossing(event: PointerEvent): void {
  const { draft } = state;
  const svg = picture.querySelector("svg");
  if (!draft || !svg || state.tab !== "cloth") return;
  const box = svg.getBoundingClientRect();
  const view = clothWindow(draft, extentOptions(draft));
  // The picture keeps its shape inside its box, so there can be room at the sides.
  const scale = Math.min(box.width / view.ends, box.height / view.picks);
  const column = Math.floor((event.clientX - box.left - (box.width - view.ends * scale) / 2) / scale);
  const row = Math.floor((event.clientY - box.top - (box.height - view.picks * scale) / 2) / scale);
  if (column < 0 || column >= view.ends || row < 0 || row >= view.picks) return;
  const end = view.endAt(column);
  const pick = view.pickAt(row);
  const shafts = cycle(draft.threading, end);
  const isUp = cycle(liftPlan(draft), pick).some((shaft) => shafts.includes(shaft)) === (draft.shed === "rising");
  readout.textContent = `End ${end + 1}, on shaft ${shafts.join("+") || "none"}, goes ${isUp ? "over" : "under"} pick ${pick + 1}.`;
}

// At the loom

function showPick(draft: Draft): void {
  const { picks } = clothSize(draft);
  const last = lastPick(draft);
  // The place is kept even if the cloth is too short for it just now, since its size may be half typed.
  const pick = Math.min(state.pick, last);
  const colour = cycle(draft.weft, pick);
  const shafts = cycle(liftPlan(draft), pick);
  element("pick-count", HTMLParagraphElement).textContent = draft.picks
    ? `Pick ${pick + 1} of ${picks}`
    : `Pick ${pick + 1}, which is ${(pick % picks) + 1} of ${picks} in the repeat`;
  const verb = draft.shed === "rising" ? "raise" : "lower";
  const moved = shafts.length > 0 ? shaftNames(shafts) : "nothing";
  const pressed = draft.lift.kind === "treadles" ? cycle(draft.lift.treadling, pick) : undefined;
  element("pick-press", HTMLParagraphElement).textContent = pressed
    ? pressed.length > 0 ? `Press ${pressed.join(" and ")}` : "Press nothing"
    : `${sentence(verb)} ${moved}`;
  const swatch = make("span", "yarn");
  swatch.style.background = colour;
  const about = `${sentence(colourText(colour))} weft.${pressed ? ` This ${verb}s ${moved}.` : ""}`;
  element("pick-lift", HTMLParagraphElement).replaceChildren(swatch, about);
  element("pick-back", HTMLButtonElement).disabled = pick === 0;
  element("pick-next", HTMLButtonElement).disabled = pick === last;

  // The cloth so far, growing upwards as it does on the loom, with the newest pick at the top.
  const shown = Math.min(pick + 1, 16);
  const recent = { ...draft, weft: rotated(draft.weft, pick + 1 - shown), lift: { kind: "plan", plan: rotated(liftPlan(draft), pick + 1 - shown) } } as const;
  element("pick-picture", HTMLDivElement).innerHTML = drawCloth(recent, { ends: Math.min(clothWindow(draft, {}).ends, 48), picks: shown });
}

/** Where the weaving ends. Without a length it goes on from one repeat to the next, for as long as there is warp. */
function lastPick(draft: Draft): number {
  const LONGEST = 1_000_000;
  return (draft.picks ?? LONGEST) - 1;
}

function rotated<T>(items: readonly T[], by: number): T[] {
  return items.map((_, i) => cycle(items, i + by));
}

function goToPick(pick: number): void {
  state.pick = pick;
  memory.write("pick", String(pick));
}

function movePick(by: number): void {
  if (!state.draft) return;
  const last = lastPick(state.draft);
  goToPick(Math.min(last, Math.max(0, Math.min(state.pick, last) + by)));
  showPick(state.draft);
}

// Painting

function showPainting(isMoving = false): void {
  const { painting, cursor } = state;
  const { grid } = painting;
  canvas.innerHTML = painting.draw(document.activeElement === canvas ? cursor : undefined);
  element("paint-ends", HTMLInputElement).value = String(grid.ends);
  element("paint-picks", HTMLInputElement).value = String(grid.picks);
  if (isMoving) return;
  element("paint-undo", HTMLButtonElement).disabled = state.painted.length === 0;
  memory.write("painting", grid.toString());

  const draft = paintedDraft();
  element("paint-preview", HTMLDivElement).innerHTML = drawCloth(draft, { ends: 40, picks: 24 });
  const { problems, warpShare } = check(draft);
  const loom = `${draft.shafts} ${draft.shafts === 1 ? "shaft" : "shafts"} and ${draft.treadles} ${draft.treadles === 1 ? "treadle" : "treadles"}`;
  element("paint-answer", HTMLParagraphElement).textContent = warpShare === 0
    ? "Fill some squares to see what it takes to weave them."
    : `This needs ${loom}. ` + (problems.length === 0 ? "The cloth holds together." : `But ${problems[0]!.message}.`);
}

/** The draft for what is painted, in the colours of the one being written. */
function paintedDraft(): Draft {
  const plain = draftFromGrid(state.painting.grid);
  const { draft } = element("paint-pairs", HTMLInputElement).checked ? reduceTreadles(plain, 1_000_000) : { draft: plain };
  return { ...draft, title: "Painted", warp: state.draft?.warp ?? draft.warp, weft: state.draft?.weft ?? draft.weft };
}

/** Puts a new painting in place of the old one, which can be brought back. */
function paint(change: Painting, canUndo = true): void {
  if (canUndo) remember();
  state.painting = change;
  state.cursor = { pick: Math.min(state.cursor.pick, change.grid.picks - 1), end: Math.min(state.cursor.end, change.grid.ends - 1) };
  showPainting();
}

function remember(): void {
  const MOST = 200;
  state.painted.push(state.painting);
  if (state.painted.length > MOST) state.painted.shift();
}

function undoPainting(): void {
  const before = state.painted.pop();
  if (before) paint(before, false);
}

/** The square under the pointer. */
function squareAt(event: PointerEvent): { pick: number; end: number } | undefined {
  const box = canvas.querySelector("svg")!.getBoundingClientRect();
  const { ends, picks } = state.painting.grid;
  const column = Math.floor(((event.clientX - box.left) / box.width) * ends);
  const row = Math.floor(((event.clientY - box.top) / box.height) * picks);
  if (column < 0 || column >= ends || row < 0 || row >= picks) return undefined;
  return { pick: picks - 1 - row, end: ends - 1 - column };
}

function setUpPainting(): void {
  /** What the drag in progress is doing to the squares it crosses, and the last one it reached. */
  let drag: { fill: boolean; last?: { pick: number; end: number } | undefined } | undefined;
  const stroke = (event: PointerEvent): void => {
    const square = squareAt(event);
    if (!drag) return;
    // A stroke that leaves the squares starts afresh where it comes back.
    if (!square) return void (drag.last = undefined);
    const from = drag.last ?? square;
    // A fast pointer skips squares, so fill everything on the straight line from the last one.
    const [picks, ends] = [square.pick - from.pick, square.end - from.end];
    const count = Math.max(Math.abs(picks), Math.abs(ends), 1);
    let { painting } = state;
    for (let i = 0; i <= count; i++) {
      const [pick, end] = [from.pick + Math.round((picks * i) / count), from.end + Math.round((ends * i) / count)];
      if (painting.grid.warpUp(pick, end) !== drag.fill) painting = painting.with(pick, end, drag.fill);
    }
    drag.last = square;
    state.cursor = square;
    if (painting === state.painting) return;
    state.painting = painting;
    showPainting();
  };
  canvas.addEventListener("pointerdown", (event) => {
    const square = squareAt(event);
    if (!square || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    remember();
    drag = { fill: !state.painting.grid.warpUp(square.pick, square.end) };
    stroke(event);
  });
  canvas.addEventListener("pointermove", stroke);
  for (const type of ["pointerup", "pointercancel"] as const) canvas.addEventListener(type, () => (drag = undefined));
  for (const type of ["focus", "blur"] as const) canvas.addEventListener(type, () => showPainting(true));

  const MOVES: Record<string, [number, number]> = { ArrowUp: [1, 0], ArrowDown: [-1, 0], ArrowLeft: [0, 1], ArrowRight: [0, -1] };
  canvas.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "z") {
      event.preventDefault();
      return undoPainting();
    }
    if (hasModifier(event)) return;
    const { grid } = state.painting;
    const { pick, end } = state.cursor;
    const move = MOVES[event.key];
    if (move) {
      state.cursor = { pick: (pick + move[0] + grid.picks) % grid.picks, end: (end + move[1] + grid.ends) % grid.ends };
      showPainting(true);
    } else if (event.key === " " || event.key === "Enter") {
      paint(state.painting.with(pick, end, !grid.warpUp(pick, end)));
    } else return;
    event.preventDefault();
    const now = state.cursor;
    canvas.setAttribute("aria-label", `End ${now.end + 1}, pick ${now.pick + 1}: ${state.painting.grid.warpUp(now.pick, now.end) ? "warp on top" : "weft on top"}`);
  });

  for (const id of ["paint-ends", "paint-picks"] as const) {
    const box = element(id, HTMLInputElement);
    box.addEventListener("change", () => {
      const { ends, picks } = state.painting.grid;
      const typed = Math.round(Number(box.value));
      // An empty box or a wild number changes nothing, and goes back to what it was.
      if (box.value.trim() === "" || !(typed >= 1)) return showPainting(true);
      const size = Math.min(LARGEST, Math.max(SMALLEST, typed));
      paint(id === "paint-ends" ? state.painting.resized(picks, size) : state.painting.resized(size, ends));
    });
  }
  onClick("paint-undo", undoPainting);
  onClick("paint-invert", () => paint(state.painting.inverted()));
  onClick("paint-clear", () => paint(Painting.blank(state.painting.grid.picks, state.painting.grid.ends)));
  onClick("paint-copy", () => state.draft && paint(fromCloth(state.draft)));
  onClick("paint-use", () => replaceSource(toSource(paintedDraft())));
  element("paint-pairs", HTMLInputElement).addEventListener("change", () => showPainting());
}

/** As much of a cloth's repeat as there is room to paint. */
function fromCloth(draft: Draft): Painting {
  const repeat = smallestRepeat(weave(draft));
  const fit = (size: number): number => Math.min(LARGEST, size < SMALLEST ? SMALLEST : size);
  return new Painting(repeat).resized(fit(repeat.picks), fit(repeat.ends));
}

// Opening and saving

/** Opens something else in the editor, and shows its cloth. Undo brings back what was there. */
function replaceSource(text: string): void {
  const focused = document.activeElement;
  goToPick(0);
  source.focus({ preventScroll: true });
  source.select();
  // This old command is the only way to change the text and leave undo working.
  if (!document.execCommand("insertText", false, text)) source.value = text;
  source.setSelectionRange(0, 0);
  source.scrollTop = 0;
  memory.write("source", source.value);
  // The painting is a cloth of its own and the help is only words, so from there nothing new would be seen.
  if (state.tab === "paint" || state.tab === "help") chooseTab("cloth");
  update();
  // Typing goes on from where it was. On a phone, leaving it in the text would open the keyboard over the cloth.
  if (!(focused instanceof HTMLElement) || focused === document.body) return;
  const next = focused.checkVisibility() ? focused : document.querySelector<HTMLElement>("[role=tab][aria-selected=true]")!;
  next.focus({ preventScroll: true });
}

async function openFile(file: File): Promise<void> {
  const MOST = 5_000_000;
  const name = make("code", "", file.name);
  if (file.size > MOST) return explain(name, " is too big to be a weaving draft.");
  const text = decodeText(new Uint8Array(await file.arrayBuffer()));
  if (!/\.wif$/i.test(file.name) && !/^\s*\[wif\]/i.test(text)) return replaceSource(text);
  try {
    const { draft, warnings } = readWif(text);
    replaceSource(toSource(draft));
    if (warnings.length > 0) explain(name, ` was read, but ${warnings.join("; ")}.`);
  } catch (error) {
    if (!(error instanceof WifError)) throw error;
    explain(name, ` cannot be read: ${error.message}.`);
  }
}

/** Opens a file, and says so if even that fails, such as for a folder. */
function open(file: File): void {
  openFile(file).catch(() => explain(make("code", "", file.name), " cannot be opened."));
}

function explain(...parts: (string | HTMLElement)[]): void {
  const item = make("li", "problem");
  item.append(...parts);
  messages.prepend(item);
}

function save(kind: string): void {
  const { draft } = state;
  if (kind !== "heddle" && !draft) return explain("There is no working draft to save yet.");
  if (kind !== "heddle" && !state.isCurrent) explain("What is written now has a mistake in it, so this saves the last version that worked.");
  const name = (draft?.title || "draft").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "") || "draft";
  const kinds: Record<string, () => [string, string, string]> = {
    heddle: () => [`${name}.heddle`, "text/plain", source.value],
    wif: () => [`${name}.wif`, "text/plain", writeWif(draft!)],
    cloth: () => [`${name}-cloth.svg`, "image/svg+xml", drawCloth(draft!, extentOptions(draft!))],
    draft: () => [`${name}-draft.svg`, "image/svg+xml", drawDraft(draft!)],
    steps: () => [`${name}.md`, "text/markdown", writeSteps(draft!)],
  };
  const [file, type, text] = kinds[kind]!();
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = file;
  link.click();
  // The browser needs the address a little longer than the click takes.
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

// Small helpers

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const made = document.createElement(tag);
  if (className) made.className = className;
  if (text) made.textContent = text;
  return made;
}

/** Starts with a capital. */
function sentence(text: string): string {
  return text[0]!.toUpperCase() + text.slice(1);
}

/** A message as text for the page, where what stands between backticks is code. Code is left as it was typed. */
function rich(message: string): (string | HTMLElement)[] {
  const parts = message.split("`");
  // A backtick with no partner is only a backtick.
  if (parts.length % 2 === 0) return [sentence(message)];
  return parts.flatMap((part, i): (string | HTMLElement)[] => (part === "" ? [] : i % 2 === 1 ? [make("code", "", part)] : [i === 0 ? sentence(part) : part]));
}

function withText<E extends HTMLElement>(to: E, message: string): E {
  to.append(...rich(message));
  return to;
}

/** Whether a key press is meant for the browser rather than the page. */
function hasModifier(event: KeyboardEvent): boolean {
  return event.ctrlKey || event.altKey || event.metaKey;
}

function onClick(id: string, run: () => void): void {
  element(id, HTMLButtonElement).addEventListener("click", run);
}

function matchScroll(): void {
  highlighted.scrollTop = source.scrollTop;
}

// Setting up

function setUp(): void {
  const examples = element("examples", HTMLSelectElement);
  source.addEventListener("input", () => {
    memory.write("source", source.value);
    examples.value = "";
    // Keep the colours in step with the typing, and leave the rest until there is a pause.
    highlighted.innerHTML = highlight(source.value, []);
    matchScroll();
    clearTimeout(waiting);
    waiting = window.setTimeout(update, 150);
  });
  source.addEventListener("scroll", matchScroll);

  examples.append(new Option("Choose…", ""), ...GALLERY.map(({ title, name }) => new Option(title, name)));
  examples.addEventListener("change", () => {
    const example = GALLERY.find(({ name }) => name === examples.value);
    if (!example) return;
    replaceSource(example.source);
    // The list stays on the example, so that the arrow keys can go from one to the next.
    examples.value = example.name;
  });

  const file = element("file", HTMLInputElement);
  onClick("open", () => file.click());
  file.addEventListener("change", () => {
    if (file.files?.[0]) open(file.files[0]);
    file.value = "";
  });
  onClick("save", () => save(element("save-as", HTMLSelectElement).value));
  // Text can be dragged about inside the editor too, and that is none of our business.
  const hasFile = (event: DragEvent): boolean => event.dataTransfer?.types.includes("Files") ?? false;
  document.addEventListener("dragover", (event) => {
    if (!hasFile(event)) return;
    event.preventDefault();
    document.body.classList.add("dropping");
  });
  document.addEventListener("dragleave", (event) => {
    if (!event.relatedTarget) document.body.classList.remove("dropping");
  });
  document.addEventListener("drop", (event) => {
    if (!hasFile(event)) return;
    event.preventDefault();
    document.body.classList.remove("dropping");
    const dropped = event.dataTransfer?.files[0];
    if (dropped) open(dropped);
  });

  const tabs = [...document.querySelectorAll<HTMLButtonElement>("[role=tab]")];
  for (const [i, button] of tabs.entries()) {
    button.addEventListener("click", (event) => {
      const tab = button.dataset["tab"] as Tab;
      chooseTab(tab);
      // The arrow keys go from tab to tab here, but someone who came with a pointer means to weave with them.
      if (tab === "loom" && event.detail > 0) element("pick-next", HTMLButtonElement).focus({ preventScroll: true });
    });
    button.addEventListener("keydown", (event) => {
      const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (by === undefined) return;
      const next = tabs[(i + by + tabs.length) % tabs.length]!;
      next.focus();
      next.click();
    });
  }
  extent.addEventListener("change", showTab);
  element("layers", HTMLInputElement).addEventListener("change", showTab);
  element("help", HTMLElement).innerHTML = renderReference(REFERENCE);
  picture.addEventListener("pointermove", readCrossing);
  picture.addEventListener("pointerdown", readCrossing);
  onClick("print", () => window.print());

  onClick("pick-next", () => movePick(1));
  onClick("pick-back", () => movePick(-1));
  onClick("pick-restart", () => movePick(-Infinity));
  document.addEventListener("keydown", (event) => {
    const isTyping = event.target instanceof HTMLElement && event.target.closest("textarea, input, select, [role=tab]");
    const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
    if (state.tab !== "loom" || isTyping || by === undefined || hasModifier(event)) return;
    event.preventDefault();
    movePick(by);
  });
  setUpPainting();

  state.pick = Math.max(0, Math.floor(Number(memory.read("pick"))) || 0);
  const tab = memory.read("tab");
  if (tab && Object.hasOwn(PANELS, tab)) state.tab = tab as Tab;
  source.value = memory.read("source") ?? GALLERY.find(({ name }) => name === "rosepath")!.source;
  state.painting = rememberedPainting() ?? state.painting;
  update();
}

function rememberedPainting(): Painting | undefined {
  try {
    const grid = Grid.parse(memory.read("painting") ?? "");
    return new Painting(grid).resized(Math.min(LARGEST, grid.picks), Math.min(LARGEST, grid.ends));
  } catch {
    return undefined;
  }
}

setUp();
