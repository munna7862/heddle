import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { BUILTINS } from "../src/lang/builtins.ts";
import { YARN_COLOURS } from "../src/lang/colours.ts";
import { compile } from "../src/lang/compiler.ts";
import { formatDiagnostic } from "../src/lang/diagnostics.ts";
import { STATEMENT_WORDS } from "../src/lang/lexer.ts";

const root = new URL("../", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, root), "utf8");
const pages = ["README.md", ...readdirSync(new URL("docs/", root)).filter((f) => f.endsWith(".md")).map((f) => `docs/${f}`)];
const reference = read("docs/language.md");

/** What a sequence expands to, as the reference writes it. */
function expand(sequence: string): string {
  const { draft, diagnostics } = compile(`let unit(k) = 1 k 2 k\nthreading: ${sequence} unit(1)\nliftplan: 1`);
  assert.ok(draft, `${sequence}: ${diagnostics[0]?.message}`);
  return draft.threading.slice(0, -4).map((set) => set.join("+") || "0").join(" ");
}

describe("the documentation", () => {
  test("every whole example compiles without a word of complaint", () => {
    let found = 0;
    for (const page of pages) {
      for (const [, source] of read(page).matchAll(/```heddle\n([\s\S]*?)```/g)) {
        found++;
        const { diagnostics } = compile(source!);
        assert.deepEqual(diagnostics.map((d) => formatDiagnostic(d, source!, page)), []);
      }
    }
    assert.ok(found >= 3);
  });

  test("every example in the reference's tables gives what it says", () => {
    const rows = [...reference.matchAll(/^\| `([^`|]+)` \| `([\d+ ]+)` \|$/gm)].map(([, from, to]) => [from!, to!]);
    const functions = [...reference.matchAll(/\| `([^`|]+)` is `([^`|]+)` \|$/gm)].map(([, from, to]) => [from!, to!]);
    assert.ok(rows.length >= 7 && functions.length >= 10, `${rows.length} and ${functions.length}`);
    for (const [from, to] of [...rows, ...functions]) assert.equal(expand(from!), expand(to!), from);
  });

  test("the reference leaves nothing out", () => {
    for (const word of STATEMENT_WORDS) assert.ok(reference.includes(word), word);
    for (const name of BUILTINS.keys()) assert.match(reference, new RegExp(`^\\| \`${name}\\(`, "m"), name);
    const listed = /built-in yarn names: ([^.]*)\./.exec(reference)![1]!.match(/[a-z]+/g);
    assert.deepEqual(listed, [...YARN_COLOURS.keys()]);
  });

  test("the README shows what the program really prints", () => {
    const [, command, shown] = /```\n\$ node src\/cli\.ts (check \S+)\n([\s\S]*?)```/.exec(read("README.md"))!;
    const { stdout } = spawnSync(process.execPath, ["src/cli.ts", ...command!.split(" ")], { cwd: fileURLToPath(root), encoding: "utf8" });
    assert.equal(shown, stdout);
  });

  test("the README shows a real error", () => {
    const source = "shafts 4\n\nlet unit(k) = 1 k 5 k\nthreading: unit(2)\nliftplan: 1 2";
    const error = formatDiagnostic(compile(source).diagnostics[0]!, source, "twill.heddle");
    assert.ok(read("README.md").includes(`\`\`\`\n${error}\n\`\`\``), error);
  });

  test("links between files lead somewhere", () => {
    for (const page of pages) {
      const links = [...read(page).matchAll(/\]\(([^)#]+)\)|src="([^"]+)"/g)].map(([, a, b]) => a ?? b!);
      for (const link of links.filter((l) => !/^https?:/.test(l))) {
        assert.ok(existsSync(new URL(link, new URL(page, root))), `${page} links to ${link}`);
      }
    }
  });
});
