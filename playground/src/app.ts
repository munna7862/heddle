import {
  check,
  clothSize,
  compile,
  describeFloat,
  draftFromGrid,
  drawCloth,
  drawDraft,
  liftPlan,
  positionAt,
  readWif,
  reduceTreadles,
  toSource,
  weave,
  WifError,
  writeSteps,
  writeWif,
  type Diagnostic,
  type Draft,
  type Report,
} from "../../src/index.ts";
import { cycle } from "../../src/core/draft.ts";
import { smallestRepeat } from "../../src/core/structure.ts";
import { windowOf, type Window } from "../../src/io/view.ts";
import { colourText } from "../../src/lang/emit.ts";
import { highlight } from "./highlight.ts";
import { renderMarkdown } from "./markdown.ts";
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
const readout = element("readout", HTMLSpanElement);
const extent = element("extent", HTMLSelectElement);
const steps = element("steps", HTMLElement);
const canvas = element("canvas", HTMLDivElement);

type Tab = "cloth" | "back" | "draft" | "steps" | "loom" | "paint";
const PANELS: Record<Tab, string> = {
  cloth: "panel-picture",
  back: "panel-picture",
  draft: "panel-picture",
  steps: "panel-steps",
  loom: "panel-loom",
  paint: "panel-paint",
};

/** A whole cloth can be enormous, and a picture of this many threads is as much as a browser likes. */
const LARGEST_PICTURE = 300;

const state = {
  /** The last source that compiled, which the pictures show even while there is a mistake. */
  draft: undefined as Draft | undefined,
  tab: "cloth" as Tab,
  pick: 0,
  painting: Painting.blank(8, 8),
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

function update(): void {
  const text = source.value;
  const { draft, diagnostics } = compile(text);
  highlighted.innerHTML = highlight(text, diagnostics);
  matchScroll();
  memory.write("source", text);

  const report = draft && check(draft);
  showVerdict(diagnostics, report);
  showMessages(diagnostics, report);
  facts.replaceChildren(...(draft && report ? describe(draft, report) : []));
  if (draft) {
    state.draft = draft;
    drawSelvedge(draft);
  }
  element("stale", HTMLDivElement).hidden = Boolean(draft) || !state.draft || state.tab === "paint";
  if (draft) showTab();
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
    body.append(sentence(message));
    if (help) body.append(make("span", "help", sentence(help)));
    item.append(body);
    return item;
  });
  if (diagnostics.length > MOST) items.push(make("li", "", `And ${diagnostics.length - MOST} more.`));
  for (const { message, help } of report?.problems ?? []) {
    const item = make("li", "problem", `${sentence(message)}.`);
    item.append(make("span", "help", `${sentence(help)}.`));
    items.push(item);
  }
  messages.replaceChildren(...items);
}

function describe(draft: Draft, report: Report): HTMLElement[] {
  const list: [string, string][] = [["Loom", draft.lift.kind === "plan" ? `${draft.shafts} shafts, lift plan` : `${draft.shafts} shafts, ${draft.treadles} treadles`]];
  if (report.structure) list.push(["Structure", report.structure]);
  list.push(["Repeat", `${report.repeat.ends} ends by ${report.repeat.picks} picks`]);
  const longest = Object.values(report.longest).sort((a, b) => b.length - a.length)[0];
  if (longest) list.push(["Longest float", describeFloat(longest)]);
  list.push(["Face", `${Math.round(report.warpShare * 100)}% warp, ${100 - Math.round(report.warpShare * 100)}% weft`]);
  list.push(["Plain weave", report.tabby ? `shafts ${report.tabby[0].join("+")} against ${report.tabby[1].join("+")}` : "not on this threading"]);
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
  for (const id of new Set(Object.values(PANELS))) element(id, HTMLDivElement).hidden = id !== PANELS[tab];
  if (!draft) return;
  if (tab === "steps") steps.innerHTML = renderMarkdown(writeSteps(draft));
  else if (tab === "loom") showPick(draft);
  else if (tab === "paint") showPainting();
  else showPicture(draft, tab);
}

function chooseTab(tab: Tab): void {
  state.tab = tab;
  memory.write("tab", tab);
  if (tab === "paint") element("stale", HTMLDivElement).hidden = true;
  showTab();
}

function showPicture(draft: Draft, view: "cloth" | "back" | "draft"): void {
  const options = extentOptions(draft);
  picture.className = view === "draft" ? "is-draft" : "";
  picture.innerHTML = view === "draft" ? drawDraft(draft, options) : drawCloth(draft, { ...options, side: view === "back" ? "back" : "face" });
  readout.textContent = view === "cloth" ? "Point at the cloth to see which threads cross there." : view === "back" ? "The cloth turned over, so end 1 is on the left." : "End 1 is on the right, and pick 1 is at the top.";
}

function extentOptions(draft: Draft): { ends: number; picks: number } {
  if (extent.value !== "whole") return { ends: Number(extent.value), picks: Number(extent.value) };
  const { ends, picks } = clothSize(draft);
  return { ends: Math.min(ends, LARGEST_PICTURE), picks: Math.min(picks, LARGEST_PICTURE) };
}

/** Names the threads under the pointer. */
function readCrossing(event: PointerEvent): void {
  const { draft } = state;
  const svg = picture.querySelector("svg");
  if (!draft || !svg || state.tab !== "cloth") return;
  const box = svg.getBoundingClientRect();
  const view: Window = windowOf(draft, extentOptions(draft));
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
  const { ends, picks } = clothSize(draft);
  state.pick = Math.min(state.pick, picks - 1);
  const { pick } = state;
  const colour = cycle(draft.weft, pick);
  const shafts = cycle(liftPlan(draft), pick);
  element("pick-count", HTMLParagraphElement).textContent = `Pick ${pick + 1} of ${picks}`;
  const verb = draft.shed === "rising" ? "raise" : "lower";
  const moved = shafts.length > 0 ? `${shafts.length === 1 ? "shaft" : "shafts"} ${shafts.join(", ")}` : "nothing";
  const pressed = draft.lift.kind === "treadles" ? cycle(draft.lift.treadling, pick) : undefined;
  element("pick-press", HTMLParagraphElement).textContent = pressed
    ? pressed.length > 0 ? `Press ${pressed.join(" and ")}` : "Press nothing"
    : `${sentence(verb)} ${moved}`;
  const swatch = make("span", "yarn");
  swatch.style.background = colour;
  const about = pressed ? `${colourText(colour)} weft. This ${verb}s ${moved}.` : `${colourText(colour)} weft.`;
  element("pick-lift", HTMLParagraphElement).replaceChildren(swatch, about);
  element("pick-back", HTMLButtonElement).disabled = pick === 0;
  element("pick-next", HTMLButtonElement).disabled = pick === picks - 1;

  // The cloth so far, growing upwards as it does on the loom, with the newest pick at the top.
  const shown = Math.min(pick + 1, 16);
  const recent = { ...draft, weft: rotated(draft.weft, pick + 1 - shown), lift: { kind: "plan", plan: rotated(liftPlan(draft), pick + 1 - shown) } } as const;
  element("pick-picture", HTMLDivElement).innerHTML = drawCloth(recent, { ends: Math.min(ends, 48), picks: shown, firstPick: "bottom" });
  memory.write("pick", String(pick));
}

function rotated<T>(items: readonly T[], by: number): T[] {
  return items.map((_, i) => cycle(items, i + by));
}

function movePick(by: number): void {
  if (!state.draft) return;
  const { picks } = clothSize(state.draft);
  state.pick = Math.min(picks - 1, Math.max(0, state.pick + by));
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

  const draft = paintedDraft();
  element("paint-preview", HTMLDivElement).innerHTML = drawCloth(draft, { ends: 40, picks: 24 });
  const { problems } = check(draft);
  const loom = `${draft.shafts} ${draft.shafts === 1 ? "shaft" : "shafts"} and ${draft.treadles} ${draft.treadles === 1 ? "treadle" : "treadles"}`;
  element("paint-answer", HTMLParagraphElement).textContent =
    `This needs ${loom}. ` + (problems.length === 0 ? "The cloth holds together." : `But ${problems[0]!.message}.`);
}

/** The draft for what is painted, in the colours of the one being written. */
function paintedDraft(): Draft {
  const plain = draftFromGrid(state.painting.grid);
  const { draft } = element("paint-pairs", HTMLInputElement).checked ? reduceTreadles(plain, 1_000_000) : { draft: plain };
  return { ...draft, title: "Painted", warp: state.draft?.warp ?? draft.warp, weft: state.draft?.weft ?? draft.weft };
}

function paint(change: Painting): void {
  state.painting = change;
  state.cursor = { pick: Math.min(state.cursor.pick, change.grid.picks - 1), end: Math.min(state.cursor.end, change.grid.ends - 1) };
  showPainting();
}

/** The square under the pointer. */
function squareAt(event: PointerEvent): { pick: number; end: number } | undefined {
  const box = canvas.querySelector("svg")!.getBoundingClientRect();
  const { ends, picks } = state.painting.grid;
  const column = Math.floor(((event.clientX - box.left) / box.width) * ends);
  const pick = Math.floor(((event.clientY - box.top) / box.height) * picks);
  if (column < 0 || column >= ends || pick < 0 || pick >= picks) return undefined;
  return { pick, end: ends - 1 - column };
}

function setUpPainting(): void {
  /** What the drag in progress is doing to the squares it crosses. */
  let filling: boolean | undefined;
  const stroke = (event: PointerEvent): void => {
    const square = squareAt(event);
    if (!square || filling === undefined || state.painting.grid.warpUp(square.pick, square.end) === filling) return;
    state.cursor = square;
    state.painting = state.painting.with(square.pick, square.end, filling);
    showPainting();
  };
  canvas.addEventListener("pointerdown", (event) => {
    const square = squareAt(event);
    if (!square || event.button !== 0) return;
    canvas.setPointerCapture(event.pointerId);
    filling = !state.painting.grid.warpUp(square.pick, square.end);
    stroke(event);
  });
  canvas.addEventListener("pointermove", stroke);
  for (const type of ["pointerup", "pointercancel"] as const) canvas.addEventListener(type, () => (filling = undefined));
  for (const type of ["focus", "blur"] as const) canvas.addEventListener(type, () => showPainting(true));

  const MOVES: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, 1], ArrowRight: [0, -1] };
  canvas.addEventListener("keydown", (event) => {
    const { grid } = state.painting;
    const { pick, end } = state.cursor;
    const move = MOVES[event.key];
    if (move) {
      state.cursor = { pick: (pick + move[0] + grid.picks) % grid.picks, end: (end + move[1] + grid.ends) % grid.ends };
      showPainting(true);
    } else if (event.key === " " || event.key === "Enter") {
      state.painting = state.painting.with(pick, end, !grid.warpUp(pick, end));
      showPainting();
    } else return;
    event.preventDefault();
    const now = state.cursor;
    canvas.setAttribute("aria-label", `End ${now.end + 1}, pick ${now.pick + 1}: ${state.painting.grid.warpUp(now.pick, now.end) ? "warp on top" : "weft on top"}`);
  });

  const size = (id: string): number => {
    const typed = Math.round(Number(element(id, HTMLInputElement).value)) || SMALLEST;
    return Math.min(LARGEST, Math.max(SMALLEST, typed));
  };
  for (const id of ["paint-ends", "paint-picks"]) {
    element(id, HTMLInputElement).addEventListener("change", () => paint(state.painting.resized(size("paint-picks"), size("paint-ends"))));
  }
  onClick("paint-invert", () => paint(state.painting.inverted()));
  onClick("paint-clear", () => paint(Painting.blank(state.painting.grid.picks, state.painting.grid.ends)));
  onClick("paint-copy", () => state.draft && paint(fromCloth(state.draft)));
  onClick("paint-use", () => {
    replaceSource(toSource(paintedDraft()));
    chooseTab("draft");
  });
  element("paint-pairs", HTMLInputElement).addEventListener("change", () => showPainting());
}

/** As much of a cloth's repeat as there is room to paint. */
function fromCloth(draft: Draft): Painting {
  const repeat = smallestRepeat(weave(draft));
  const fit = (size: number): number => Math.min(LARGEST, size < SMALLEST ? SMALLEST : size);
  return new Painting(repeat).resized(fit(repeat.picks), fit(repeat.ends));
}

// Opening and saving

function replaceSource(text: string): void {
  source.focus();
  source.select();
  // This old command is the only way to change the text and leave undo working.
  if (!document.execCommand("insertText", false, text)) source.value = text;
  source.setSelectionRange(0, 0);
  source.scrollTop = 0;
  update();
}

async function openFile(file: File): Promise<void> {
  const MOST = 5_000_000;
  if (file.size > MOST) return explain(`${file.name} is too big to be a weaving draft.`);
  const text = await file.text();
  if (!/\.wif$/i.test(file.name) && !/^\s*\[wif\]/i.test(text)) return replaceSource(text);
  try {
    const { draft, warnings } = readWif(text);
    replaceSource(toSource(draft));
    if (warnings.length > 0) explain(`${file.name} was read, but ${warnings.join("; ")}.`);
  } catch (error) {
    if (!(error instanceof WifError)) throw error;
    explain(`${file.name} cannot be read: ${error.message}.`);
  }
}

function explain(message: string): void {
  messages.prepend(make("li", "problem", message));
}

function save(kind: string): void {
  const { draft } = state;
  if (kind !== "heddle" && !draft) return;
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

/** Starts with a capital, and drops the marks that show code in the terminal. */
function sentence(text: string): string {
  const plain = text.replaceAll("`", "");
  return plain[0]!.toUpperCase() + plain.slice(1);
}

function onClick(id: string, run: () => void): void {
  element(id, HTMLButtonElement).addEventListener("click", run);
}

function matchScroll(): void {
  highlighted.scrollTop = source.scrollTop;
}

// Setting up

function setUp(): void {
  let waiting = 0;
  source.addEventListener("input", () => {
    // Keep the colours in step with the typing, and leave the rest until there is a pause.
    highlighted.innerHTML = highlight(source.value, []);
    matchScroll();
    clearTimeout(waiting);
    waiting = window.setTimeout(update, 150);
  });
  source.addEventListener("scroll", matchScroll);

  const examples = element("examples", HTMLSelectElement);
  examples.append(new Option("Choose…", ""), ...GALLERY.map(({ title, name }) => new Option(title, name)));
  examples.addEventListener("change", () => {
    const example = GALLERY.find(({ name }) => name === examples.value);
    if (example) replaceSource(example.source);
    state.pick = 0;
    examples.value = "";
  });

  const file = element("file", HTMLInputElement);
  onClick("open", () => file.click());
  file.addEventListener("change", () => {
    if (file.files?.[0]) void openFile(file.files[0]);
    file.value = "";
  });
  const saveAs = element("save", HTMLSelectElement);
  saveAs.addEventListener("change", () => {
    save(saveAs.value);
    saveAs.value = "";
  });
  document.addEventListener("dragover", (event) => {
    event.preventDefault();
    document.body.classList.add("dropping");
  });
  document.addEventListener("dragleave", (event) => {
    if (!event.relatedTarget) document.body.classList.remove("dropping");
  });
  document.addEventListener("drop", (event) => {
    event.preventDefault();
    document.body.classList.remove("dropping");
    const dropped = event.dataTransfer?.files[0];
    if (dropped) void openFile(dropped);
  });

  const tabs = [...document.querySelectorAll<HTMLButtonElement>("[role=tab]")];
  for (const [i, button] of tabs.entries()) {
    button.addEventListener("click", () => chooseTab(button.dataset["tab"] as Tab));
    button.addEventListener("keydown", (event) => {
      const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
      if (by === undefined) return;
      const next = tabs[(i + by + tabs.length) % tabs.length]!;
      next.focus();
      next.click();
    });
  }
  extent.addEventListener("change", showTab);
  picture.addEventListener("pointermove", readCrossing);
  picture.addEventListener("pointerdown", readCrossing);
  onClick("print", () => window.print());

  onClick("pick-next", () => movePick(1));
  onClick("pick-back", () => movePick(-1));
  onClick("pick-restart", () => movePick(-Infinity));
  document.addEventListener("keydown", (event) => {
    const isTyping = event.target instanceof HTMLElement && event.target.closest("textarea, input, select, [role=tab]");
    const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
    if (state.tab !== "loom" || isTyping || by === undefined) return;
    event.preventDefault();
    movePick(by);
  });
  setUpPainting();

  state.pick = Math.max(0, Math.floor(Number(memory.read("pick"))) || 0);
  const tab = memory.read("tab");
  if (tab && Object.hasOwn(PANELS, tab)) state.tab = tab as Tab;
  source.value = memory.read("source") ?? GALLERY.find(({ name }) => name === "rosepath")!.source;
  update();
  if (state.draft) state.painting = fromCloth(state.draft);
  // If what was remembered has a mistake in it, there is no draft yet to show, but the tabs still need drawing.
  showTab();
}

setUp();
