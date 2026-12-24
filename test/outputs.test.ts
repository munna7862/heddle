import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { check } from "../src/core/checks.ts";
import { clothSize, cycle, liftPlan, type Draft } from "../src/core/draft.ts";
import { weave } from "../src/core/weave.ts";
import { writeSteps } from "../src/io/steps.ts";
import { drawCloth, drawDraft, escapeXml } from "../src/io/svg.ts";
import { colourCloth, textDraft } from "../src/io/terminal.ts";
import { decodeText, readWif, WifError } from "../src/io/wif-read.ts";
import { writeWif } from "../src/io/wif-write.ts";
import { compile } from "../src/lang/compiler.ts";
import { colourText } from "../src/lang/emit.ts";
import { makeDraft, randomDraft, sets } from "./support/drafts.ts";
import { forRandomCases } from "./support/random.ts";

const twill = makeDraft({
  title: "Twill",
  threading: sets(1, 2, 3, 4),
  lift: { kind: "treadles", tieup: sets([1, 2], [2, 3], [3, 4], [1, 4]), treadling: sets(1, 2, 3, 4) },
  warp: ["#112233"],
  weft: ["#ddeeff"],
});

/** What each crossing of a cloth looks like: the colour of the thread on top. */
function colours(draft: Draft, picks: number, ends: number): string[][] {
  const grid = weave(draft, picks, ends);
  return Array.from({ length: picks }, (_, p) =>
    Array.from({ length: ends }, (_, e) => (grid.warpUp(p, e) ? cycle(draft.warp, e) : cycle(draft.weft, p))),
  );
}

describe("WIF", () => {
  test("a file read back weaves the same cloth in the same colours", () => {
    forRandomCases(400, (random) => {
      const draft = randomDraft(random);
      const { ends, picks } = clothSize(draft);
      if (ends * picks > 40_000) return;
      const { draft: again, warnings } = readWif(writeWif(draft));
      assert.deepEqual(warnings, []);
      assert.deepEqual(clothSize(again), { ends, picks });
      assert.deepEqual(colours(again, picks, ends), colours(draft, picks, ends));
      assert.deepEqual([again.title, again.notes, again.shafts, again.shed], [draft.title, draft.notes, draft.shafts, draft.shed]);
    });
  });

  // Written by hand from the specification, not by this program.
  const BY_HAND = `; a comment
[wif]
version=1.1
[Contents]
Threading=yes
[TREADLING]
2=2 ; second pick
1=1
3=1
4=2,1
[TIEUP]
1=1,3
2=4,2
[THREADING]
1=1
2=2
3=3
4=4
5=1,3
[WARP]
Threads=6
Color=2
[WEFT]
Threads=4
Color=1,0,0,0
[WEAVING]
Treadles=2
SHAFTS=4
rising shed=ON
[COLOR PALETTE]
Range=0,999
Entries=2
[COLOR TABLE]
1=999,0,0
2=0,0,999
[WARP COLORS]
3=1
[TEXT]
TITLE=By hand
[PRIVATE SOMETHING]
Threads=9
`;

  test("reads what the format allows: any order, any case, comments, gaps and scaled colours", () => {
    const { draft, warnings } = readWif(BY_HAND);
    assert.deepEqual(warnings, []);
    assert.equal(draft.title, "By hand");
    assert.deepEqual(draft.threading, [[1], [2], [3], [4], [1, 3], []]);
    assert.deepEqual(liftPlan(draft), [[1, 3], [2, 4], [1, 3], [1, 2, 3, 4]]);
    assert.deepEqual(draft.warp, ["#0000ff", "#0000ff", "#ff0000", "#0000ff", "#0000ff", "#0000ff"]);
    assert.deepEqual(draft.weft, ["#ff0000"]);
    assert.deepEqual([draft.shed, draft.shafts, draft.treadles, draft.ends, draft.picks], ["rising", 4, 2, 6, 4]);
    assert.deepEqual(readWif(BY_HAND.replaceAll("\n", "\r\n")).draft, draft);
  });

  test("headings with nothing under them do not hide a lift plan", () => {
    const text = "[THREADING]\n1=1\n2=2\n[TIEUP]\n[TREADLING]\n[LIFTPLAN]\n1=1\n2=2\n[WARP]\nThreads=2\n[WEFT]\nThreads=2\n[WEAVING] ; [sic]\nRising Shed=1";
    const { draft, warnings } = readWif(text);
    assert.deepEqual(draft.lift, { kind: "plan", plan: [[1], [2]] });
    assert.deepEqual(warnings, []);
  });

  test("tables filled with zeros do not hide a lift plan either", () => {
    const file = (tieup: string, treadling: string): string =>
      `[WEAVING]\nRising Shed=1\n[THREADING]\n1=1\n2=2\n[TIEUP]\n${tieup}\n[TREADLING]\n${treadling}\n[LIFTPLAN]\n1=1\n2=2\n[WARP]\nThreads=2\n[WEFT]\nThreads=2`;
    for (const text of [file("1=0\n2=", "1=0\n2=0"), file("1=1\n2=2", "1=0\n2=0"), file("1=\n2=", "1=1\n2=2")]) {
      const { draft, warnings } = readWif(text);
      assert.deepEqual(draft.lift, { kind: "plan", plan: [[1], [2]] });
      assert.match(warnings.join(), /move no shafts, so the \[LIFTPLAN\] is used/);
    }
    assert.equal(readWif(file("1=1\n2=2", "1=1\n2=2")).draft.lift.kind, "treadles");
  });

  test("a lift plan is read when there is no treadling", () => {
    const plan = makeDraft({ threading: sets(1, 2), lift: { kind: "plan", plan: sets(1, 2, 0) }, shed: "sinking" });
    const { draft } = readWif(writeWif(plan));
    assert.deepEqual(draft.lift, plan.lift);
    assert.equal(draft.shed, "sinking");
  });

  test("a cloth spelt out thread by thread is folded back into its repeat", () => {
    const { draft } = readWif(writeWif({ ...twill, ends: 42, picks: 5 }));
    assert.equal(draft.threading.length, 4);
    // Five picks of a four-pick treadling are not enough to call it a repeat.
    assert.equal(draft.lift.kind === "treadles" && draft.lift.treadling.length, 5);
  });

  test("gives the units of the threads, which PyWeaving insists on", () => {
    for (const section of ["WARP", "WEFT"]) assert.match(writeWif(twill), new RegExp(`\\[${section}\\]\\r\\n(?:\\w+=.*\\r\\n)*Units=centimeters\\r\\n`));
  });

  test("notes may be numbered from 0, as PyWeaving does", () => {
    assert.deepEqual(readWif(`${BY_HAND}\n[NOTES]\n1=and beat hard\n0=Wind on slowly`).draft.notes, ["Wind on slowly", "and beat hard"]);
  });

  test("reads accents from older Windows programs, and wide characters", () => {
    const [old, modern] = [Buffer.from("Title=Köper", "latin1"), Buffer.from("\ufeffTitle=Köper", "utf8")];
    assert.deepEqual([decodeText(old), decodeText(modern)], ["Title=Köper", "Title=Köper"]);
    const wide = Buffer.from("\ufeffTitle=Köper", "utf16le");
    assert.deepEqual([decodeText(wide), decodeText(Buffer.from(wide).swap16())], ["Title=Köper", "Title=Köper"]);
  });

  test("says what is odd about a file but reads it", () => {
    const warningsFor = (change: (text: string) => string): readonly string[] => readWif(change(BY_HAND)).warnings;
    assert.match(warningsFor((t) => t.replace("rising shed=ON\n", ""))[0]!, /does not say whether shafts rise or sink/);
    assert.match(warningsFor((t) => t.replace("Threads=6\n", ""))[0]!, /does not give the number of threads, so 5/);
    assert.match(warningsFor((t) => t.replace("Threads=6", "Threads=3"))[0]!, /\[THREADING\] lists 2 more than the 3/);
    assert.match(warningsFor((t) => t.replace("SHAFTS=4", "Shafts=2"))[0]!, /says 2 shafts but uses shaft 4/);
    assert.match(warningsFor((t) => t.replace("3=3\n", "3=3\n3=2\n"))[0]!, /repeats "3"/);
    assert.match(warningsFor((t) => t.replace("999,0,0", "red"))[0]!, /colour 1 is not three numbers/);
    assert.match(warningsFor((t) => t.replace("4=2,1", "4=2,5"))[0]!, /treadle 5 is pressed, but/);
    for (const range of ["255", "255,0", "7,7"]) {
      const { draft, warnings } = readWif(BY_HAND.replace(/^Range=.*$/im, `Range=${range}`));
      assert.match(warnings.join(), /0 to 255 is assumed/, range);
      assert.ok(draft.warp.concat(draft.weft).some((colour) => colour !== "#000000"));
    }
    assert.match(warningsFor((t) => t.replace("\n3=1\n[TEXT]", "\n3=99\n[TEXT]"))[0]!, /^1 warp thread has no colour from the \[COLOR TABLE\], so the file's own default is used$/);
    assert.deepEqual(warningsFor((t) => t.replace("\n3=1\n[TEXT]", "\n3=\n[TEXT]")), []);
    const noTable = warningsFor((t) => t.replace(/\[COLOR TABLE\]\n1=.*\n2=.*\n/, ""));
    assert.match(noTable.join("\n"), /^6 warp threads have .* Heddle's usual #[0-9a-f]{6} is used\n4 weft threads have /);
    const many = warningsFor((t) => t + "Threads=1\n".repeat(5000));
    assert.equal(many.length, 21);
    assert.equal(many.at(-1), "and 4980 more like these");
  });

  test("explains why a file cannot be read", () => {
    const fails = (text: string, message: RegExp): void => {
      assert.throws(() => readWif(text), (error) => error instanceof WifError && message.test(error.message));
    };
    fails("hello", /not a WIF file/);
    fails("[WIF]\nVersion=1.1", /no \[THREADING\]/);
    fails("[THREADING]\n1=1\n[WEFT]\nThreads=2", /neither a \[TIEUP\]/);
    fails("[THREADING]\n1=1", /how many threads the weft has/);
    fails(BY_HAND.replace("3=3", "3=x"), /"x" in \[THREADING\] is not a number/);
    fails(BY_HAND.replace("3=3", "3=99999"), /the most is 1,024/);
    fails(BY_HAND.replace("Threads=6", "Threads=99999999"), /the most is 100,000/);
  });

  test("a damaged file is read or refused, never a crash", () => {
    forRandomCases(1500, (random) => {
      const lines = BY_HAND.split("\n");
      for (let i = random.int(1, 4); i > 0; i--) {
        const at = random.int(0, lines.length - 1);
        lines[at] = random.pick(["", "=", "[", "[]", "9=9,9", "Threads=0", "1=", "x", lines[at]!.slice(0, 3), "Range=5,5"]);
      }
      try {
        check(readWif(lines.join("\n")).draft);
      } catch (error) {
        assert.ok(error instanceof WifError, String(error));
      }
    });
  });
});

/** Paints the thick lines of an SVG onto squares, to see the colour beside the ridge of each. */
function paint(svg: string, columns: number, rows: number): string[][] {
  const seen = Array.from({ length: rows }, () => Array<string>(columns).fill("none"));
  const shapes = [...svg.matchAll(/<path stroke="(#\w{6})" stroke-width="(\S+)" d="([^"]*)"\/>/g)];
  assert.ok(shapes.length > 0);
  // Look a quarter of the way into each square, which is past the dark edge and before the ridge.
  const LOOK = 0.25;
  for (const [, colour, thickness, data] of shapes) {
    const half = Number(thickness) / 2;
    for (const [, x, y, direction, length] of data!.matchAll(/M([\d.]+) ([\d.]+)([hv])([\d.]+)/g)) {
      const [px, py, long] = [Number(x), Number(y), Number(length)];
      const [left, right, top, bottom] =
        direction === "h" ? [px, px + long, py - half, py + half] : [px - half, px + half, py, py + long];
      for (let row = Math.ceil(top - LOOK); row + LOOK <= bottom; row++) {
        for (let column = Math.ceil(left - LOOK); column + LOOK <= right; column++) seen[row]![column] = colour!;
      }
    }
  }
  return seen;
}

describe("pictures", () => {
  test("the cloth shows the thread on top at every crossing", () => {
    forRandomCases(150, (random) => {
      const draft = randomDraft(random);
      const [ends, picks] = [random.int(1, 20), random.int(1, 20)];
      const expected = colours(draft, picks, ends);
      const at = (view: object): string[][] => paint(drawCloth(draft, { ends, picks, ...view }), ends, picks);
      assert.deepEqual(at({ firstEnd: "left", firstPick: "top" }), expected);
      assert.deepEqual(at({ firstPick: "top" }), expected.map((row) => row.toReversed()));
      // Unless told otherwise, the cloth is as it lies on the loom: pick 1 nearest the weaver, end 1 on the right.
      assert.deepEqual(at({}), expected.toReversed().map((row) => row.toReversed()));
    });
  });

  test("the back shows the other thread at every crossing, turned over", () => {
    forRandomCases(100, (random) => {
      const draft = randomDraft(random);
      const [ends, picks] = [random.int(1, 12), random.int(1, 12)];
      const under = colours({ ...draft, shed: draft.shed === "rising" ? "sinking" : "rising" }, picks, ends);
      // End 1 is on the right from the front, so it is on the left from the back.
      assert.deepEqual(paint(drawCloth(draft, { ends, picks, side: "back" }), ends, picks), under.toReversed());
    });
  });

  test("the draft is laid out as in a printed one", () => {
    const text = textDraft({ ...twill, ends: 4, picks: 4 });
    assert.equal(
      text,
      [
        "■ · · ·  · · ■ ■",
        "· ■ · ·  · ■ ■ ·",
        "· · ■ ·  ■ ■ · ·",
        "· · · ■  ■ · · ■",
        "",
        "· · ■ ■  ■ · · ·",
        "· ■ ■ ·  · ■ · ·",
        "■ ■ · ·  · · ■ ·",
        "■ · · ■  · · · ■",
        "",
      ].join("\n"),
    );
    // The filled squares of the SVG are the same ones, in the same places.
    const svg = drawDraft({ ...twill, ends: 4, picks: 4 });
    const squares = [.../<path fill="#20242c" d="([^"]*)"/.exec(svg)![1]!.matchAll(/M([\d.]+) ([\d.]+)/g)];
    const rows = text.split("\n").map((line) => [...line.replace("  ", " _ ").replaceAll(" ", "")]);
    const expected = rows.flatMap((row, y) => row.flatMap((mark, x) => (mark === "■" ? [`${x} ${y}`] : [])));
    // The threading starts below the colour bar and half a square of space.
    assert.deepEqual(squares.map(([, x, y]) => `${Math.floor(Number(x))} ${Math.floor(Number(y) - 1.5)}`).sort(), expected.sort());
  });

  test("a title cannot break out of the picture", () => {
    const svg = drawCloth({ ...twill, title: '</title><script>alert("1")</script>\u0000' });
    assert.ok(!svg.includes("<script"));
    assert.equal(escapeXml(`a&b<"'\u0001`), "a&#38;b&#60;&#34;&#39;");
  });

  test("a huge cloth is drawn only in part", () => {
    const svg = drawCloth({ ...twill, ends: 100_000, picks: 100_000 });
    assert.match(svg, /120 ends by 120 picks/);
    assert.ok(drawCloth(twill, { ends: 99_999, picks: 1 }).includes("1000 ends by 1 picks"));
  });

  test("a small repeat is shown several times over", () => {
    assert.match(drawCloth(twill), /48 ends by 48 picks/);
    assert.match(drawCloth({ ...twill, ends: 6 }), /6 ends by 48 picks/);
  });

  test("the terminal cloth has a line for every two picks", () => {
    const lines = colourCloth({ ...twill, ends: 4, picks: 5 }).trimEnd().split("\n");
    assert.equal(lines.length, 3);
    assert.equal(lines[0]!.match(/▀/g)!.length, 4);
    // The first pick is on the last line, and has the warp on top at ends 1 and 2, which are on the right.
    const [warp, weft] = ["17;34;51", "221;238;255"];
    const colours = [...lines[2]!.matchAll(/38;2;([\d;]+)m/g)].map(([, colour]) => colour);
    assert.deepEqual(colours, [weft, weft, warp, warp]);
    const back = colourCloth({ ...twill, ends: 4, picks: 5 }, { side: "back" }).trimEnd().split("\n");
    assert.deepEqual([...back[2]!.matchAll(/38;2;([\d;]+)m/g)].map(([, colour]) => colour), [weft, weft, warp, warp]);
  });
});

describe("instructions", () => {
  test("say everything needed to weave it", () => {
    const steps = writeSteps({ ...twill, notes: ["A note."], warp: ["#112233", "#112233", "#f3ead7"], ends: 26, picks: 10 });
    for (const part of [
      "# Twill",
      "26 ends by 10 picks, on 4 shafts and 4 treadles with a rising shed.",
      "A note.",
      "- #112233: 18 ends\n- cream: 8 ends",
      "- 8 times: 2 #112233, 1 cream\n- then: 2 #112233",
      "| 1 | 7 |\n| 2 | 7 |\n| 3 | 6 |\n| 4 | 6 |",
      "Thread these 4 ends 6 times:\n\n- `1 2 3 4`\n\nThen the first 2 ends of them once more.",
      "| 4 | 1, 4 |",
      "raise shafts 1 and 3, then shafts 2 and 4",
      "Weave these 4 picks 2 times:",
      "| 1 | 1 | 1, 2 |",
    ]) {
      assert.ok(steps.includes(part), `missing: ${part}\n\n${steps}`);
    }
  });

  test("warn before a cloth that will not hold together", () => {
    const steps = writeSteps(makeDraft({ threading: sets(1, 2, 3), lift: { kind: "plan", plan: sets(1, 2) } }));
    assert.match(steps, /## Before you start\n\n- \*\*End 3 is never caught by the weft\.\*\*/);
  });

  test("say how to weave a hem only as far as the tie-up allows", () => {
    const hemWith = (...tieup: (number | number[])[]): string =>
      writeSteps({ ...twill, lift: { ...twill.lift, tieup: sets(...tieup) } as Draft["lift"], treadles: tieup.length });
    assert.match(writeSteps(twill), /The treadles are not tied for this, so it takes two more/);
    assert.match(hemWith([1, 2], [2, 3], [3, 4], [1, 4], [2, 4], [1, 3]), /Those are treadles 6 and 5\./);
    assert.match(hemWith(1, 2, 3, 4), /For that, press 1 and 3, then 2 and 4\./);
    assert.match(hemWith(4, [1, 3], 2, 1), /For that, press 2, then 1 and 3\./);
    assert.match(hemWith([1, 3], [1, 2], [2, 3], [1, 4]), /Pressing 1 does the first of these, but the other takes one more treadle/);
    assert.match(hemWith([1, 2], [2, 4], [2, 3], [1, 4]), /Pressing 2 does the second of these/);
  });

  test("ask only for the size that is missing", () => {
    assert.match(writeSteps(twill), /Add `ends` and `picks` to the draft/);
    assert.match(writeSteps({ ...twill, ends: 40 }), /Add `picks` to the draft/);
    assert.doesNotMatch(writeSteps({ ...twill, ends: 40, picks: 40 }), /to the draft/);
  });

  test("following them by hand gives the cloth", () => {
    forRandomCases(200, (random) => {
      const draft = randomDraft(random);
      const { ends, picks } = clothSize(draft);
      if (ends > 400 || picks > 400) return;
      const text = writeSteps(draft);
      assert.deepEqual(threadingFrom(text, ends), Array.from({ length: ends }, (_, e) => cycle(draft.threading, e).join("+") || "none"));
      assert.deepEqual(warpFrom(text), Array.from({ length: ends }, (_, e) => colourText(cycle(draft.warp, e))));
      const lifts = liftPlan(draft);
      assert.deepEqual(liftsFrom(text, picks), Array.from({ length: picks }, (_, p) => cycle(lifts, p).join(", ") || "none"));
    });
  });
});

/** Follows the instructions for threading, repeats and leftovers included. */
function threadingFrom(text: string, ends: number): string[] {
  const section = text.split("The shaft for each end")[1]!.split("\n## ")[0]!;
  const group = [...section.matchAll(/`([^`]+)`/g)].flatMap(([, row]) => row!.split(/ · | /));
  return follow(section, group, ends);
}

/** Follows the instructions for winding the warp, and gives the colour of each end. */
function warpFrom(text: string): string[] {
  const section = text.split("## 1. Wind the warp\n")[1]!.split("\n## ")[0]!;
  const [totals, order] = section.split("In order, starting from end 1:");
  if (order === undefined) {
    const [, colour, count] = /- (\S+): ([\d,]+) ends?/.exec(totals!)!;
    return Array<string>(Number(count)).fill(colour!);
  }
  return [...order.matchAll(/^- (?:(\d+) times: |then: )?(.*)$/gm)].flatMap(([, times, stripes]) => {
    const once = stripes!.split(", ").flatMap((stripe) => {
      const [count, colour] = stripe.split(" ");
      return Array<string>(Number(count)).fill(colour!);
    });
    return Array.from({ length: Number(times ?? 1) }, () => once).flat();
  });
}

/** Follows the instructions for weaving, and gives the shafts moved on each pick. */
function liftsFrom(text: string, picks: number): string[] {
  const section = text.split(/## \d\. Weave\n/)[1]!;
  const rows = [...section.matchAll(/^\| \d+ \|(.*)\|$/gm)].map(([, row]) => row!.split("|").map((cell) => cell.trim()));
  const column = section.includes("| Press |") ? 1 : 0;
  return follow(section, rows.map((row) => row[column]!), picks);
}

function follow(section: string, group: string[], total: number): string[] {
  const times = Number(/ (\d+) times:/.exec(section)?.[1] ?? 1);
  const left = /Then the first (?:(\d+) )?/.exec(section);
  const all = [...Array.from({ length: times }, () => group).flat(), ...group.slice(0, left ? Number(left[1] ?? 1) : 0)];
  assert.equal(all.length, total);
  return all;
}

describe("the gallery", () => {
  const folder = new URL("../gallery/", import.meta.url);
  const files = readdirSync(folder).filter((name) => name.endsWith(".heddle"));
  /** What is known about each cloth from weaving books, not from this program. */
  const FACTS: Record<string, { structure?: string; longest: number; shafts: number; plainWeave: boolean; problems?: number }> = {
    "advancing-twill": { longest: 6, shafts: 8, plainWeave: false },
    basket: { structure: "2/2 basket weave", longest: 2, shafts: 2, plainWeave: false },
    "broken-twill": { longest: 3, shafts: 4, plainWeave: true },
    damask: { longest: 5, shafts: 10, plainWeave: false },
    denim: { structure: "3/1 twill", longest: 3, shafts: 4, plainWeave: true },
    "double-weave": { longest: 3, shafts: 4, plainWeave: true },
    "falls-apart": { longest: 3, shafts: 4, plainWeave: true, problems: 1 },
    herringbone: { longest: 2, shafts: 4, plainWeave: false },
    houndstooth: { structure: "2/2 twill", longest: 2, shafts: 4, plainWeave: true },
    "log-cabin": { structure: "plain weave", longest: 1, shafts: 2, plainWeave: true },
    overshot: { longest: 8, shafts: 4, plainWeave: true },
    "plain-weave": { structure: "plain weave", longest: 1, shafts: 2, plainWeave: true },
    rosepath: { longest: 3, shafts: 4, plainWeave: true },
    "satin-5": { structure: "5-shaft satin, move 2", longest: 4, shafts: 5, plainWeave: false },
    "summer-and-winter": { longest: 3, shafts: 4, plainWeave: true },
    tartan: { structure: "2/2 twill", longest: 2, shafts: 4, plainWeave: true },
    "twill-2-2": { structure: "2/2 twill", longest: 2, shafts: 4, plainWeave: true },
    waffle: { longest: 7, shafts: 5, plainWeave: true },
  };

  test("every example is described here", () => {
    assert.deepEqual(files.map((name) => name.replace(".heddle", "")).sort(), Object.keys(FACTS).sort());
  });

  for (const [name, facts] of Object.entries(FACTS)) {
    test(name, () => {
      const { draft, diagnostics } = compile(readFileSync(new URL(`${name}.heddle`, folder), "utf8"));
      assert.deepEqual(diagnostics, []);
      const report = check(draft!);
      const lengths = Object.values(report.longest).map((float) => float.length);
      assert.equal(Math.max(...lengths), facts.longest);
      assert.equal(report.structure, facts.structure);
      assert.equal(draft!.shafts, facts.shafts);
      assert.equal(report.tabby !== undefined, facts.plainWeave);
      assert.equal(report.problems.length, facts.problems ?? 0, report.problems.map((p) => p.message).join("\n"));
      drawCloth(draft!);
      drawDraft(draft!);
      writeSteps(draft!);
    });
  }

  test("overshot without its pattern weft is a whole cloth", () => {
    const source = readFileSync(new URL("overshot.heddle", folder), "utf8");
    const draft = compile(source).draft!;
    const ground = liftPlan(draft).filter((_, pick) => pick % 2 === 1);
    const report = check({ ...draft, lift: { kind: "plan", plan: ground } });
    assert.equal(report.structure, "plain weave");
    assert.ok(report.holdsTogether);
  });

  test("houndstooth, block by block", () => {
    // The classic check on paper: four dark and four light threads each way over a 2/2 twill, worked out by hand.
    const draft = compile(readFileSync(new URL("houndstooth.heddle", folder), "utf8")).draft!;
    const dark = colours(draft, 8, 8).map((row) => row.map((c) => (c === draft.warp[0] ? "#" : ".")).join(""));
    assert.deepEqual(dark, ["####..##", "#####..#", "######..", "####.##.", "##......", ".##.....", "..##....", "#..#...."]);
  });
});
