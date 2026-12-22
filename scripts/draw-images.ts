/**
 * Draws the pictures in the README and the gallery page, and writes that page.
 *
 * With `--check`, it only says whether the files in the repository are up to date.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { check, clothSize, compile, drawCloth, drawDraft, type Draft } from "../src/index.ts";

const root = new URL("../", import.meta.url);
mkdirSync(new URL("docs/images/", root), { recursive: true });

let stale = 0;
function put(path: string, text: string): void {
  const file = new URL(path, root);
  if (!process.argv.includes("--check")) return writeFileSync(file, text);
  if (existsSync(file) && readFileSync(file, "utf8") === text) return;
  console.error(`${path} is out of date. Run: npm run build`);
  stale++;
}

const page = ["# Gallery", "", "Most of these are traditional structures, and each is a few lines of Heddle. Click a name for its source. The pictures show the cloth as it lies on the loom, with the first pick at the bottom.", ""];
for (const file of readdirSync(new URL("gallery/", root)).filter((name) => name.endsWith(".heddle")).sort()) {
  const { draft } = compile(readFileSync(new URL(`gallery/${file}`, root), "utf8"));
  if (!draft) throw new Error(`gallery/${file} does not compile`);
  const name = file.replace(".heddle", "");
  put(`docs/images/${name}.svg`, drawCloth(draft, { ...sizeFor(draft), cell: 6 }));
  const { structure, patternRepeat, problems } = check(draft);
  const about = [`${draft.shafts} shafts`, structure, `repeat of ${patternRepeat.ends} by ${patternRepeat.picks}`].filter(Boolean).join(", ");
  page.push(`## [${draft.title}](../gallery/${file})`, "", `![${draft.title}](images/${name}.svg)`, "", ...draft.notes, "", `*${about}*`, "");
  if (problems.length > 0) page.push(`> ${problems.map((problem) => problem.message).join(". ")}.`, "");
  if (name === "rosepath") put("docs/images/rosepath-draft.svg", drawDraft(draft, { ends: 24, picks: 24 }));
}
put("docs/gallery.md", `${page.join("\n").trimEnd()}\n`);
if (stale > 0) process.exitCode = 1;

/** Enough of the cloth to see the pattern repeat, or most of one repeat if it is big. */
function sizeFor(draft: Draft): { ends: number; picks: number } {
  const { ends, picks } = clothSize(draft);
  return { ends: Math.min(96, Math.max(48, ends)), picks: Math.min(64, Math.max(48, picks)) };
}
