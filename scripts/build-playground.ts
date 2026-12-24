/**
 * Builds the playground into one HTML file that works straight from a disk.
 *
 * Browsers will not load script modules from a local file, so the script, the
 * styles and the gallery all go inside the page.
 *
 * With `--check`, it only says whether the file in the repository is up to date.
 */
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { compile } from "../src/index.ts";

const root = new URL("../", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, root), "utf8");
const OUTPUT = new URL("playground/heddle.html", root);

const gallery = readdirSync(new URL("gallery/", root))
  .filter((file) => file.endsWith(".heddle"))
  .sort()
  .map((file) => {
    const source = read(`gallery/${file}`);
    const { draft } = compile(source);
    if (!draft) throw new Error(`gallery/${file} does not compile`);
    return { name: file.replace(".heddle", ""), title: draft.title, source };
  });

// The help is the language reference, without the part that is for people who write parsers.
const grammar = /^## Grammar\n[\s\S]*?(?=^## )/m;
if (!grammar.test(read("docs/language.md"))) throw new Error("docs/language.md has no Grammar section to leave out");
const reference = read("docs/language.md").replace(grammar, "");

const bundle = await build({
  entryPoints: [fileURLToPath(new URL("playground/src/app.ts", root))],
  bundle: true,
  write: false,
  minify: true,
  // Without this, letters outside ASCII are written as escapes and take more room.
  charset: "utf8",
  format: "iife",
  target: ["es2023"],
  define: { GALLERY: JSON.stringify(gallery), REFERENCE: JSON.stringify(reference) },
  // The banner tells anyone who opens the file where to find the source it was made from.
  banner: { js: "/* Built from playground/src by scripts/build-playground.ts. Do not edit. */" },
});
// These would end the script early, or hide its end. They can only be inside strings, where \x3C means the same.
const script = `\n${bundle.outputFiles[0]!.text.replace(/<(?=\/script|script|!--)/gi, "\\x3C")}`;
const hash = createHash("sha256").update(script).digest("base64");

// The page may run this one script and nothing else, and may not talk to any server at all.
const policy = [
  "default-src 'none'",
  `script-src 'sha256-${hash}'`,
  "style-src 'unsafe-inline'",
  "img-src data:",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

const html = read("playground/src/index.html")
  .replace("%CSP%", () => policy)
  .replace(/\n\s*%STYLE%\n\s*/, () => `\n${read("playground/src/style.css")}`)
  .replace(/\n\s*%SCRIPT%\n\s*/, () => script);

if (process.argv.includes("--check")) {
  if (readFileSync(OUTPUT, "utf8") !== html) {
    console.error("playground/heddle.html is out of date. Run: npm run build");
    process.exit(1);
  }
  console.log("playground/heddle.html is up to date.");
} else {
  writeFileSync(OUTPUT, html);
  console.log(`Wrote playground/heddle.html (${Math.round(html.length / 1024)} KB)`);
}
