import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { highlight } from "../playground/src/highlight.ts";
import { CLOTH_COLOURS, colourLayers, describeColours, LOOSE_COLOUR } from "../playground/src/layer-colours.ts";
import { renderMarkdown, renderReference } from "../playground/src/markdown.ts";
import { Painting } from "../playground/src/painting.ts";
import { compile } from "../src/lang/compiler.ts";
import { check } from "../src/core/checks.ts";
import { Grid } from "../src/core/grid.ts";
import { findLayers } from "../src/core/layers.ts";
import { draftFromGrid } from "../src/core/solve.ts";
import { writeSteps } from "../src/io/steps.ts";
import { clothWindow } from "../src/io/view.ts";
import { gridFromBits, randomGrid } from "./support/drafts.ts";
import { forRandomCases } from "./support/random.ts";

/** The text a browser would show for some HTML. */
function textOf(html: string): string {
  return html.replace(/<[^>]*>/g, "").replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)));
}

describe("colouring the source", () => {
  test("marks each kind of word", () => {
    const html = highlight('colour x = #123456 // note\nwarp: x "a<b"', []);
    assert.equal(
      html,
      [
        '<span class="t-word">colour</span> <span class="t-colour" style="--yarn:#123456">x</span> <span class="t-mark">=</span>',
        '<span class="t-colour" style="--yarn:#123456">#123456</span> <span class="t-comment">// note</span>\n',
      ].join(" ") +
        '<span class="t-word">warp</span><span class="t-mark">:</span> <span class="t-colour" style="--yarn:#123456">x</span> <span class="t-text">&#34;a&#60;b&#34;</span>\n',
    );
  });

  test("a name of the weaver's own is not a yarn, even if a yarn has that name", () => {
    const coloured = (source: string): string[] =>
      [...highlight(source, []).matchAll(/class="t-colour"[^>]*>([^<]+)</g)].map(([, name]) => name!);
    assert.deepEqual(coloured("let rose = 1..4 1 4..2 threading: rose warp: cream weft: rust"), ["cream", "rust"]);
    // Until it is defined, it is still the yarn.
    assert.deepEqual(coloured("let half = rose cream let rose = half warp: rose"), ["rose", "cream"]);
    assert.deepEqual(coloured("let rose = rose * 2 warp: rose"), ["rose"]);
    // The blanks of a function have their names inside it and nowhere else.
    assert.deepEqual(coloured("let two(red, sky) = red sky * 2 warp: two(red, sky)"), ["red", "sky"]);
    for (const broken of ["let", "let rose", "let rose(", "let rose(red", "let rose(red,", "let (red) = 1", "let rose(1) = red"]) coloured(broken);
  });

  test("underlines a mistake in one piece", () => {
    const source = "threading: 1..5";
    const html = highlight(source, [{ severity: "error", message: "", span: { start: 11, end: 15 } }]);
    assert.ok(html.endsWith('<span class="t-error">1<span class="t-mark">..</span>5</span>\n'), html);
  });

  test("never changes the text, whatever it is and wherever the mistakes are", () => {
    const pieces = ["warp:", "indigo", "#abc", "// c", "\n", '"x"', '"', "<b>", "&", "(", "1..4", " ", "let", "é", "🧵", "treadling: 9", "\u0001", "\f"];
    forRandomCases(2000, (random) => {
      const source = random.list(random.int(0, 25), () => random.pick(pieces)).join(random.pick(["", " "]));
      assert.equal(textOf(highlight(source, compile(source).diagnostics)), `${source}\n`);
    });
  });
});

describe("showing the instructions", () => {
  test("turns Markdown into HTML", () => {
    assert.equal(
      renderMarkdown("# A <b>\n\nSome `code`.\n\n- **One** thing\n- two\n\n| A | B |\n| ---: | --- |\n| 1 | 2 |\n"),
      [
        "<h1>A &#60;b&#62;</h1>",
        "<p>Some <code>code</code>.</p>",
        "<ul><li><strong>One</strong> thing</li><li>two</li></ul>",
        "<div class=\"wide\"><table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1</td><td>2</td></tr></tbody></table></div>",
      ].join("\n"),
    );
  });
});

describe("showing instructions that hold odd notes", () => {
  test("a note cannot pass for a block of code", () => {
    const { draft } = compile('note "``` keep the fell straight" threading: 1 2 liftplan: 1 2');
    const html = renderMarkdown(writeSteps(draft!));
    assert.match(html, /keep the fell straight/);
    assert.match(html, /<h2>1\. Wind the warp<\/h2>/);
  });
});

describe("showing the language reference", () => {
  const reference = readFileSync(new URL("../docs/language.md", import.meta.url), "utf8");

  test("leaves nothing of the Markdown showing", () => {
    const html = renderReference(reference);
    // Code may hold any mark, so look only at the words around it.
    const words = textOf(html.replace(/<(pre|code)>[\s\S]*?<\/\1>/g, ""));
    assert.doesNotMatch(words, /[`#|]|\*\*|\[.*\]\(/);
    assert.equal(html.match(/<pre>/g)!.length, reference.match(/^```/gm)!.length / 2);
    assert.equal(html.match(/<h2>/g)!.length, reference.match(/^## /gm)!.length);
  });

  test("keeps blocks of code as they are, gaps and all, and colours Heddle", () => {
    const html = renderReference("Before\n\n```heddle\nwarp: red\n\nweft: x\n```\n\nafter\n\n```\na | b\n\n# c\n```\n");
    assert.match(html, /^<p>Before<\/p>\n<pre><span class="t-word">warp/);
    assert.equal(textOf(html), "Before\nwarp: red\n\nweft: x\n\nafter\na | b\n\n# c\n");
  });
});

describe("colouring the layers", () => {
  const [top, bottom] = CLOTH_COLOURS.map(({ colour }) => colour);
  const loose = LOOSE_COLOUR.colour;
  const colourOf = (source: string): { warp: readonly string[]; weft: readonly string[]; said: string } => {
    const { draft } = compile(source);
    const { layers } = check(draft!);
    return { ...colourLayers(draft!, layers), said: describeColours(layers) };
  };

  test("gives the threads of each cloth one colour, whatever they had", () => {
    const { warp, weft, said } = colourOf("threading: 1..4 tieup: 1+2+3 1+2+4 1 2 treadling: 1 3 2 4 warp: red weft: blue gold");
    assert.deepEqual([warp, weft], [[top, top, bottom, bottom], [bottom, top, bottom, top]]);
    assert.match(said, /^Separate cloths, from the top down: red, blue\. .*at the edge\.$/);
  });

  test("threads that nothing catches are never the colour of a cloth", () => {
    const { warp, weft, said } = colourOf("threading: 1 2 1 2 1 2 3 3 3 3 tieup: 1+3 2+3 treadling: 1 2");
    assert.deepEqual([warp, weft], [[top, top, top, top, top, top, loose, loose, loose, loose], [top, top]]);
    assert.equal(said, "The cloth is red. Nothing catches the threads in yellow.");
    assert.equal(colourOf("threading: 1 2 tieup: 1+2 treadling: 1").said, "Nothing catches the threads in yellow.");
  });

  test("tells apart two random cloths laid on each other in any order of threads", () => {
    let found = 0;
    forRandomCases(1500, (random) => {
      const cloths = [gridFromBits(4, 4, random.int(0, 65535)), gridFromBits(3, 4, random.int(0, 4095))] as const;
      if (cloths.some((grid) => findLayers(grid).length > 1)) return;
      found++;
      // Deal out the ends and the picks of both in a random order.
      const deal = (sizes: readonly number[]): [cloth: number, thread: number][] =>
        sizes.flatMap((size, cloth) => Array.from({ length: size }, (_, i): [number, number] => [cloth, i]))
          .map((thread) => ({ thread, order: random.int(0, 1e6) })).sort((a, b) => a.order - b.order).map(({ thread }) => thread);
      const ends = deal(cloths.map((grid) => grid.ends));
      const picks = deal(cloths.map((grid) => grid.picks));
      const both = new Grid(picks.length, ends.length, (p, e) => {
        const [[endCloth, end], [pickCloth, pick]] = [ends[e]!, picks[p]!];
        return endCloth === pickCloth ? cloths[endCloth]!.warpUp(pick, end) : endCloth < pickCloth;
      });
      const draft = draftFromGrid(both);
      const { warp, weft } = colourLayers(draft, check(draft).layers);
      assert.deepEqual(warp, ends.map(([cloth]) => [top, bottom][cloth]));
      assert.deepEqual(weft, picks.map(([cloth]) => [top, bottom][cloth]));
    });
    assert.ok(found > 50, `only ${found}`);
  });

  test("covers a cloth whose chosen size is no whole number of repeats", () => {
    // The threads past the first repeat have to be coloured too, and not taken for the first ones again.
    const { warp, weft } = colourOf("threading: 1..4 tieup: 1+2+3 1+2+4 1 2 treadling: 1 3 2 4 ends 7 picks 6");
    assert.equal(warp.length, 7);
    assert.equal(weft.length, 6);
    assert.ok([...warp, ...weft].every(Boolean));
  });
});

describe("painting", () => {
  test("changes one square, swaps all, and repeats to fill a larger size", () => {
    const one = Painting.blank(2, 2).with(0, 1, true);
    assert.equal(one.grid.toString(), ".#\n..");
    assert.equal(one.inverted().grid.toString(), "#.\n##");
    assert.equal(one.resized(3, 4).grid.toString(), ".#.#\n....\n.#.#");
  });

  test("puts end 1 on the right", () => {
    assert.match(Painting.blank(1, 3).with(0, 0, true).draw(undefined), /d="M2 0h1v1h-1z"/);
  });
});

describe("the painting and the cloth", () => {
  test("lie the same way up", () => {
    forRandomCases(200, (random) => {
      const grid = randomGrid(random, 9, 9);
      const cloth = clothWindow(draftFromGrid(grid), { ends: grid.ends, picks: grid.picks });
      const filled = new Set([...new Painting(grid).draw(undefined).matchAll(/M(\d+) (\d+)h1v1/g)].map(([, x, y]) => `${x} ${y}`));
      for (let row = 0; row < grid.picks; row++) {
        for (let column = 0; column < grid.ends; column++) {
          assert.equal(filled.has(`${column} ${row}`), grid.warpUp(cloth.pickAt(row), cloth.endAt(column)));
        }
      }
    });
  });
});

describe("the page and its script", () => {
  const read = (file: string): string => readFileSync(new URL(`../playground/src/${file}`, import.meta.url), "utf8");
  const TAGS: Record<string, string> = { Paragraph: "p", UList: "ul", DList: "dl" };

  // The script stops at once if one of these is missing, and only a browser would notice.
  test("the script asks for elements that the page has", () => {
    const page = read("index.html");
    const asked = [...read("app.ts").matchAll(/\belement\("([\w-]+)", HTML(\w*)Element\)/g)];
    assert.ok(asked.length > 25);
    for (const [, id, type] of asked) {
      const tag = page.match(new RegExp(`<(\\w+)[^>]*\\bid="${id}"`))?.[1];
      assert.ok(tag, `the page has no ${id}`);
      if (type) assert.equal(tag, TAGS[type!] ?? type!.toLowerCase(), id);
    }
    for (const [, id] of read("app.ts").matchAll(/\bonClick\("([\w-]+)"/g)) assert.match(page, new RegExp(`<button[^>]*\\bid="${id}"`));
  });
});
