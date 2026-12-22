import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { check } from "../src/core/checks.ts";
import type { Draft } from "../src/core/draft.ts";
import { weave } from "../src/core/weave.ts";
import { satinMoves } from "../src/lang/builtins.ts";
import { compile } from "../src/lang/compiler.ts";
import { formatDiagnostic, positionAt } from "../src/lang/diagnostics.ts";
import { editDistance } from "../src/lang/suggest.ts";
import { forRandomCases } from "./support/random.ts";

/** Compiles source that has to be free of errors. */
function draftOf(source: string): Draft {
  const { draft, diagnostics } = compile(source);
  assert.ok(draft, diagnostics.map((d) => formatDiagnostic(d, source, "test")).join("\n"));
  return draft;
}

/** What a sequence expands to, written the way a weaver would: `1 2 1+3`. */
function expand(sequence: string, definitions = ""): string {
  const { threading } = draftOf(`${definitions}\nthreading: ${sequence}\nliftplan: 1`);
  return threading.map((set) => set.join("+") || "0").join(" ");
}

/** Every diagnostic as `line:column message`. */
function complaints(source: string): string[] {
  return compile(source).diagnostics.map(({ span, message }) => {
    if (!span) return message;
    const { line, column } = positionAt(source, span.start);
    return `${line}:${column} ${message}`;
  });
}

describe("sequences", () => {
  // These are the examples in docs/language.md.
  const cases: [string, string][] = [
    ["1 2 3", "1 2 3"],
    ["1..4", "1 2 3 4"],
    ["4..1", "4 3 2 1"],
    ["3..3", "3"],
    ["1 2 * 3", "1 2 2 2"],
    ["(1 2) * 3", "1 2 1 2 1 2"],
    ["1..3 * 2", "1 2 3 1 2 3"],
    ["1 * 2 * 3", "1 1 1 1 1 1"],
    ["1+3 2+4", "1+3 2+4"],
    ["3+1+3", "1+3"],
    ["1..3 + 5", "1+5 2+5 3+5"],
    ["5 + 1..3", "1+5 2+5 3+5"],
    ["(1 2) + (3 4)", "1+3 2+4"],
    ["1+2 * 2", "1+2 1+2"],
    ["0 1+0", "0 1"],
    ["point(1..4)", "1 2 3 4 3 2"],
    ["point(1 2)", "1 2"],
    ["point(1)", "1"],
    ["mirror(1..4)", "1 2 3 4 3 2 1"],
    ["mirror(1)", "1"],
    ["reverse(1 2 4)", "4 2 1"],
    ["rotate(1..4, 1)", "2 3 4 1"],
    ["rotate(1..4, 9)", "2 3 4 1"],
    ["take(1..8, 3)", "1 2 3"],
    ["shift(1..4, 2, 4)", "3 4 1 2"],
    ["shift(1+4 0, 1, 4)", "1+2 0"],
    ["advance(1..3, 3, 1, 4)", "1 2 3 2 3 4 3 4 1"],
    ["interleave(5 6, 1 1 2 2)", "5 1 6 1 5 2 6 2"],
    ["interleave(1 2, 3 4 5)", "1 3 2 4 1 5 2 3 1 4 2 5"],
    ["interleave(1, 2, 3)", "1 2 3"],
    ["twill(2/2)", "1+2 2+3 3+4 1+4"],
    ["twill(1/3)", "1 2 3 4"],
    ["take(1..8, 3) take(4..1, 1)", "1 2 3 4"],
    ["1 2 * take(3, 1)", "1 2 2 2"],
    ["twill(3/1/1/3)", "1+2+3+5 2+3+4+6 3+4+5+7 4+5+6+8 1+5+6+7 2+6+7+8 1+3+7+8 1+2+4+8"],
    ["sateen(5, 2)", "1 3 5 2 4"],
    ["satin(5, 2)", "2+3+4+5 1+2+4+5 1+2+3+4 1+3+4+5 1+2+3+5"],
  ];
  for (const [source, result] of cases) {
    test(source, () => assert.equal(expand(source), result));
  }

  test("line breaks, spaces and comments only separate", () => {
    assert.equal(expand("1 // one\n\n   2\t3 // 4\n..5"), "1 2 3 4 5");
  });
});

describe("names", () => {
  test("a name stands for its sequence", () => {
    assert.equal(expand("A B A", "let A = 1 2 let B = 3..4"), "1 2 3 4 1 2");
  });

  test("a function fills in its blanks", () => {
    const unit = "let unit(k) = 1 k 2 k";
    assert.equal(expand("unit(3) * 2 unit(4)", unit), "1 3 2 3 1 3 2 3 1 4 2 4");
    assert.equal(expand("each(unit, 3 4)", unit), "1 3 2 3 1 4 2 4");
    assert.equal(expand("unit(3 4)", unit), "1 3 4 2 3 4");
  });

  test("blanks work as counts, ends of a run and parts of a step", () => {
    assert.equal(expand("f(3, 2)", "let f(n, times) = (1..n) * times 5+n"), "1 2 3 1 2 3 3+5");
    assert.equal(expand("t(1)", "let t(a) = twill(a/2)"), "1 2 3");
  });

  test("a blank hides a name outside", () => {
    assert.equal(expand("f(9) k", "let k = 1 let f(k) = k k"), "9 9 1");
  });

  test("a bracket has to touch a name to be its own", () => {
    assert.equal(expand("A (3 4)", "let A = 1 2"), "1 2 3 4");
  });

  test("an accented letter is the same however it was typed", () => {
    assert.equal(expand("gr\u00f6\u00dfe", "let gro\u0308\u00dfe = 1 2"), "1 2");
  });

  test("names can use any alphabet", () => {
    assert.equal(expand("కొలను größe my-block_2", "let కొలను = 1 let größe = 2 let my-block_2 = 3"), "1 2 3");
  });
});

describe("statements", () => {
  test("everything a draft can say", () => {
    const draft = draftOf(`
      draft "Two \\"quoted\\" words"
      note "First" note "Second"
      shafts 8 treadles 6 shed sinking ends 40 picks 30 maxfloat 5
      colour mine = #ABC
      threading: 1..4 tieup: twill(2/2) treadling: 1..4
      warp: mine * 2 indigo weft: #a4472c
    `);
    assert.equal(draft.title, 'Two "quoted" words');
    assert.deepEqual(draft.notes, ["First", "Second"]);
    assert.deepEqual(
      [draft.shafts, draft.treadles, draft.shed, draft.ends, draft.picks, draft.maxFloat],
      [8, 6, "sinking", 40, 30, 5],
    );
    assert.deepEqual(draft.warp, ["#aabbcc", "#aabbcc", "#2f3e75"]);
    assert.deepEqual(draft.weft, ["#a4472c"]);
    assert.equal(draft.lift.kind === "treadles" && draft.lift.tieup.length, 6);
  });

  test("a loom is as big as it has to be unless the draft says", () => {
    const draft = draftOf("threading: 1..4 tieup: 1+2 3+4 6 treadling: 1 2 3");
    assert.deepEqual([draft.shafts, draft.treadles], [6, 3]);
  });

  test("a lift plan needs no treadles", () => {
    const draft = draftOf("threading: 1 2 liftplan: 1 2");
    assert.equal(draft.lift.kind, "plan");
    assert.equal(draft.treadles, 0);
  });

  test("the American spelling of colour works", () => {
    assert.deepEqual(draftOf("color c = #123456 threading: 1 2 liftplan: 1 2 warp: c").warp, ["#123456"]);
  });

  test("Windows line endings and a byte order mark change nothing", () => {
    const source = 'draft "A"\nthreading: 1 2 // two\nliftplan: 1 2';
    assert.deepEqual(draftOf("\ufeff" + source.replaceAll("\n", "\r\n")), draftOf(source));
  });
});

describe("mistakes", () => {
  const REST = "\nliftplan: 1 2";
  const cases: [string, string, string[]][] = [
    ["an unknown name", "threading: 1 rosse" + REST, ["1:14 `rosse` is not defined"]],
    ["a misspelt statement", "threading: 1 2\ntreddling: 1 2\ntieup: 1 2", ["2:1 `treddling` is not a statement"]],
    ["a name without let", "rose = 1 2\nthreading: 1 2" + REST, ["1:1 `rose` is not a statement"]],
    ["commas between steps", "threading: 1, 2" + REST, ["1:13 steps are separated by spaces, not commas"]],
    ["a dash for a run", "threading: 1-4" + REST, ['1:13 "-" means nothing here']],
    ["one dot", "threading: 1.4" + REST, ['1:13 "." means nothing here']],
    ["a run with no end", "threading: 1.." + REST, ["1:13 `..` needs a number on each side"]],
    ["a run of steps", "threading: (1 2)..4" + REST, ["1:17 `..` needs a number on each side"]],
    ["an open bracket", "threading: (1 2" + REST, ["1:12 this bracket is never closed"]],
    ["a stray bracket", "threading: 1 2)" + REST, ["1:15 this bracket closes nothing"]],
    ["empty brackets", "threading: ()" + REST, ["1:12 a pair of brackets needs at least one step"]],
    ["nothing after a colon", "threading:" + REST, ["1:1 `threading` needs at least one step"]],
    ["no colon", "threading 1 2" + REST, ["1:11 `threading` needs `:` after it"]],
    ["a repeat of nothing", "threading: * 2" + REST, ["1:12 `*` needs a step before it"]],
    ["a repeat with no count", "threading: 1 2 *" + REST, ["1:16 `*` needs a number of times after it"]],
    ["a repeat of zero", "threading: 1 2 * 0" + REST, ["1:18 this number can be from 1 to 100,000"]],
    ["a sum with nothing", "threading: 1+" + REST, ["1:13 `+` needs a step after it"]],
    ["uneven sides", "threading: (1 2) + (1 2 3)" + REST, ["1:12 `+` joins 2 steps to 3 steps"]],
    ["mixed kinds", "threading: 1 indigo" + REST, ["1:14 this is made of colours, but the steps before it are numbers"]],
    ["colours for shafts", "threading: indigo" + REST, ["1:12 `threading` needs shaft numbers, but this is a colour"]],
    ["numbers for colours", "threading: 1 2 warp: 1 2" + REST, ["1:22 `warp` needs colours, but this is a number"]],
    ["a bad colour", "threading: 1 2 warp: #12" + REST, ["1:22 #12 is not a colour"]],
    ["a comment with #", "# warp of 1, 2\nthreading: 1 2 # straight" + REST, ['1:1 "#" does not start a comment', '2:16 "#" does not start a comment']],
    ["open text", 'draft "Rose\nthreading: 1 2' + REST, ["1:7 this text has no closing quote"]],
    ["too much on a line", "shafts 4 5\nthreading: 1 2" + REST, ["1:10 `shafts` takes only one value"]],
    ["a number missing", "shafts threading: 1 2" + REST, ["1:1 `shafts` needs a number"]],
    ["a reserved name", "let warp = 1 2\nthreading: 1 2" + REST, ["1:5 `warp` is a reserved word and cannot be a name"]],
    ["a built-in name", "let point = 1 2\nthreading: 1 2" + REST, ["1:5 `point` is a built-in function; choose another name"]],
    ["a name used twice", "let a = 1\nlet a = 2\nthreading: a 2" + REST, ["2:5 `a` is already defined"]],
    ["a statement twice", "threading: 1 2\nthreading: 1 2" + REST, ["2:1 `threading` is given twice"]],
    ["a name before its definition", "threading: a\nlet a = 1 2" + REST, ["1:12 `a` is not defined"]],
    ["a function without brackets", "threading: point 1 2" + REST, ["1:12 `point` is a function and needs brackets"]],
    ["brackets without a function", "let a = 1\nthreading: a(2)" + REST, ["2:12 `a` has no blanks to fill in"]],
    ["too few values", "threading: take(1 2)" + REST, ["1:12 `take` takes 2 values, but is given 1"]],
    ["too many blanks filled", "let f(k) = k\nthreading: f(1, 2)" + REST, ["2:12 `f` has 1 blank to fill in, but is given 2 values"]],
    ["blanks left open", "let f(k) = k\nthreading: f 2" + REST, ["2:12 `f` has blanks to fill in"]],
    ["the same blank twice", "let f(k, k) = k\nthreading: 1 2" + REST, ["1:10 `k` is used twice"]],
    ["taking too much", "threading: take(1 2, 3)" + REST, ["1:22 there are only 2 steps to take from"]],
    ["a shift that does not fit", "threading: shift(1..5, 1, 4)" + REST, ["1:18 5 does not fit in a size of 4"]],
    ["a run of runs", "threading: 1..4..2" + REST, ["1:16 a run has one start and one end"]],
    ["curly quotes", "draft “Rosepath”\nthreading: 1 2" + REST, ["1:7 text needs straight double quotes"]],
    ["single quotes", "draft 'Rosepath'\nthreading: 1 2" + REST, ["1:7 text needs straight double quotes"]],
    ["a comma in a definition", "let a = 1, 2\nthreading: a 2" + REST, ["1:10 steps are separated by spaces, not commas"]],
    ["a sum with nothing in a definition", "let rose = 1 +\nthreading: rose" + REST, ["1:14 `+` needs a step after it"]],
    ["a colour that is not one", "colour a = red\nthreading: 1 2 warp: a" + REST, ["1:12 `a` needs a colour"]],
    ["a reserved name for a blank", "let f(warp) = 1 warp\nthreading: f(2)" + REST, ["1:7 `warp` is a reserved word and cannot be a name"]],
    ["a built-in name for a blank", "let f(point) = 1 point\nthreading: f(2)" + REST, ["1:7 `point` is a built-in function; choose another name"]],
    ["a function that uses itself", "let f(k) = each(f, k)\nthreading: f(1)" + REST, ["1:17 `f` cannot use itself"]],
    ["a function that uses a later name", "let f(k) = k z\nlet z = 3\nthreading: f(1) z" + REST, ["1:14 `z` is not defined"]],
    ["a mistake in an unused function", "let f(k) = nope k\nthreading: 1 2" + REST, ["1:12 `nope` is not defined"]],
    ["a yarn given a second meaning", "threading: 1 2 warp: rose\ncolour rose = #123456" + REST, ["2:8 `rose` has already been used as a yarn colour"]],
    ["a built-in where a function is wanted", "threading: each(point, 1..4)" + REST, ["1:17 `each` needs a function made with `let`"]],
    ["the second of two numbers together", "shafts 4\nthreading: 1+15 2" + REST, ["2:12 there is no shaft 15: this loom has 4"]],
    ["a mistake in every use of a function", "shafts 4\nlet f(k) = 1+k\nthreading: f(9) f(10)" + REST, ["2:12 there are no shafts 9 to 10: this loom has 4"]],
    ["a satin move that is too big", "threading: satin(5, 7)" + REST, ["1:21 the move has to be less than the number of shafts, 5"]],
    ["treadles with a lift plan", "threading: 1 2 treadles 4" + REST, ["1:25 `treadles` does nothing in a draft with a lift plan"]],
    ["one slip of the finger", "shafts 4\nthreading: 1..44" + REST, ["2:12 there are no shafts 5 to 44: this loom has 4"]],
    ["a twill over nothing", "threading: twill(2/0)" + REST, ["1:18 a twill cannot go over or under 0 threads"]],
    ["mixed kinds taken in turn", "threading: interleave(1 2, indigo)" + REST, ["1:28 this is made of colours, but the steps before it are numbers"]],
    ["uneven sides, the longer first", "threading: (1 2 3) + 1 + (1 2)" + REST, ["1:12 `+` joins 3 steps to 2 steps"]],
    ["a yarn a function uses, defined later", "let f(k) = k rose\ncolour rose = #123456\nthreading: 1 2" + REST, ["2:8 `rose` has already been used as a yarn colour"]],
    ["a lone ratio", "threading: 2/2" + REST, ["1:13 `/` is only used for a twill's ratio"]],
    ["a ratio elsewhere", "threading: point(2/2)" + REST, ["1:18 a ratio only makes sense in a twill"]],
    ["a twill without one", "threading: twill(4)" + REST, ["1:18 `twill` needs a ratio"]],
    ["an odd ratio", "threading: twill(2/1/1)" + REST, ["1:18 a twill's ratio needs an under for every over"]],
    ["a satin that is a twill", "threading: satin(8, 7)" + REST, ["1:21 a move of 7 on 8 shafts makes a twill"]],
    ["a satin with gaps", "threading: satin(8, 2)" + REST, ["1:21 a move of 2 on 8 shafts leaves threads uncaught, since both divide by 2"]],
    ["a six-shaft satin", "threading: sateen(6, 2)" + REST, ["1:19 there is no regular sateen on 6 shafts"]],
    ["a shaft too high", "shafts 4\nthreading: 1..5 (5 2) * 2" + REST, ["2:12 there is no shaft 5: this loom has 4", "2:18 there is no shaft 5: this loom has 4"]],
    ["a treadle too high", "threading: 1 2 tieup: 1 2 treadling: 1 2 3", ["1:42 treadle 3 is not in the tie-up, which has 2"]],
    ["too many treadles", "treadles 1 threading: 1 2 tieup: 1 2 treadling: 1", ["1:36 the tie-up has 2 treadles, but this loom has 1"]],
    ["both kinds of lift", "threading: 1 2 tieup: 1 2 treadling: 1 2 liftplan: 1", ["1:42 a draft has either a lift plan or a tie-up and treadling, not both"]],
    ["an empty file", "", ["this draft has no threading", "this draft does not say how the shafts move"]],
    ["no tie-up", "threading: 1 2 treadling: 1 2", ["this draft has a treadling but no tie-up"]],
    ["no treadling", "threading: 1 2 tieup: 1 2", ["this draft has a tie-up but no treadling"]],
    ["a name that is not used", "let a = 1 2\nthreading: 1 2" + REST, ["1:5 `a` is never used"]],
    ["a shaft with no ends", "threading: 1 2 liftplan: 1 3", ["1:28 shaft 3 moves, but no end is threaded on it"]],
  ];
  for (const [name, source, expected] of cases) {
    test(name, () => assert.deepEqual(complaints(source), expected));
  }

  test("one run reports every mistake, and none twice", () => {
    const source = `
let a = 1 2 nope
let b = (1 2
threading: a b
tieup: 1 +
treadling: 1 (2
warp: 3
`;
    assert.deepEqual(complaints(source), [
      "2:13 `nope` is not defined",
      "3:9 this bracket is never closed",
      "5:10 `+` needs a step after it",
      "6:14 this bracket is never closed",
      "7:7 `warp` needs colours, but this is a number",
    ]);
  });

  test("suggestions name what was probably meant", () => {
    const helpFor = (source: string): string | undefined => compile(source).diagnostics[0]?.help;
    assert.equal(helpFor("treddling: 1 2"), "did you mean `treadling`?");
    assert.equal(helpFor("let rose = 1 2 threading: rsoe"), "did you mean `rose`?");
    assert.equal(helpFor("threading: 1 2 warp: indgo"), "did you mean `indigo`?");
    assert.equal(helpFor("threading: pont(1..4)"), "did you mean `point`?");
    assert.equal(helpFor("threading: 1 2\nshaft 8"), "did you mean `shafts`?");
    assert.equal(helpFor("threading: 1 2\nharnesses 4"), "the word for that here is `shafts`");
    assert.equal(helpFor("let frame = 1 2\nthreading: frames"), "did you mean `frame`?");
    assert.equal(helpFor("threading: harness"), "the word for that here is `shafts`");
    assert.equal(helpFor("tie-up: 1 2"), "did you mean `tieup`?");
    assert.match(helpFor("warp: 4 indigo 2 cream")!, /write it as in indigo \* 4/);
    assert.match(helpFor("warp: 4 * indigo")!, /put it first, as in indigo \* 4/);
    assert.equal(helpFor("threading: 1 2 x3"), "write a repeat with *, as in (1 2) * 3");
    assert.equal(helpFor("threading: satin(8, 2)"), "moves that work on 8 shafts: 3, 5");
  });

  test("an error points at the exact place", () => {
    const source = "shafts 4\n\tthreading: 1 2 15 3\nliftplan: 1";
    assert.equal(
      formatDiagnostic(compile(source).diagnostics[0]!, source, "twill.heddle"),
      [
        "error: there is no shaft 15: this loom has 4",
        " --> twill.heddle:2:17",
        "  |",
        "2 | \tthreading: 1 2 15 3",
        "  | \t               ^^",
      ].join("\n"),
    );
  });

  test("a very long line is shown only around the mistake, and the marker stays on it", () => {
    const source = `threading: ${"1 ".repeat(500)}oops ${"1 ".repeat(500)}\nliftplan: 1`;
    const lines = formatDiagnostic(compile(source).diagnostics[0]!, source, "x").split("\n");
    assert.ok(lines.every((line) => line.length < 200));
    const at = lines[4]!.indexOf("^");
    assert.equal(lines[3]!.slice(at, at + 4), "oops");
    assert.equal(lines[4]!.trimEnd().length, at + 4);
    // A mistake that runs over the end of its line is marked only as far as the line goes.
    const open = formatDiagnostic({ severity: "error", message: "m", span: { start: 2, end: 9 } }, "abcd\nefghij", "x");
    assert.ok(open.endsWith("|   ^^"));
  });

  test("a mistake inside a function points at the digit, not the call", () => {
    const source = "shafts 4\nlet f(k) = 1 k 9\nthreading: point(f(2) f(3))\nliftplan: 1";
    assert.deepEqual(complaints(source), ["2:16 there is no shaft 9: this loom has 4"]);
  });
});

describe("limits", () => {
  const within = (milliseconds: number, run: () => void): void => {
    const start = performance.now();
    run();
    assert.ok(performance.now() - start < milliseconds, `took ${Math.round(performance.now() - start)} ms`);
  };

  test("a huge repeat is refused before it is built", () => {
    within(500, () => {
      assert.deepEqual(complaints("threading: ((1 * 1000) * 1000) * 1000 liftplan: 1"), [
        "1:12 this makes 1,000,000 steps, and the most is 100,000",
      ]);
    });
  });

  test("short definitions cannot make endless work", () => {
    const definitions = Array.from({ length: 60 }, (_, i) =>
      i === 0 ? "let f0(k) = k" : `let f${i}(k) = take(f${i - 1}(k) f${i - 1}(k), 1)`,
    );
    within(5000, () => {
      const source = `${definitions.join("\n")}\nthreading: f59(1)\nliftplan: 1`;
      assert.match(complaints(source)[0]!, /this file is too much work to expand/);
    });
  });

  test("deep nesting is refused, not a crash", () => {
    assert.match(complaints(`threading: ${"(".repeat(5000)}1${")".repeat(5000)} liftplan: 1`)[0]!, /too many brackets/);
    const chain = Array.from({ length: 3000 }, (_, i) => `let f${i}(k) = ${i === 0 ? "k" : `f${i - 1}(k)`}`);
    assert.match(complaints(`${chain.join("\n")}\nthreading: f2999(1)\nliftplan: 1`)[0]!, /too many levels deep/);
    const each = Array.from({ length: 3000 }, (_, i) => `let f${i}(k) = ${i === 0 ? "k" : `each(f${i - 1}, k)`}`);
    assert.match(complaints(`${each.join("\n")}\nthreading: f2999(1)\nliftplan: 1`)[0]!, /too many levels deep/);
    assert.match(complaints(`threading: 1${" * 1".repeat(50000)}\nliftplan: 1`)[0]!, /too many repeats of repeats/);
    // Brackets and repeats together go deeper than either alone.
    let tower = "k";
    for (let i = 0; i < 99; i++) tower = `(${tower}${"*1".repeat(100)})`;
    assert.match(complaints(`let f(k) = ${tower}\nthreading: f(1) 2\nliftplan: 1 2`)[0]!, /too many levels deep/);
    const plain = Array.from({ length: 3000 }, (_, i) => `let a${i} = ${i === 0 ? "1" : `a${i - 1}`}`);
    assert.equal(draftOf(`${plain.join("\n")}\nthreading: a2999\nliftplan: 1`).threading.length, 1);
  });

  // Each of these once took many seconds or gigabytes, and is only a line or two long.
  const hostile: [string, string][] = [
    ["wide steps joined many times", "threading: (take(satin(1024, 3), 1) * 100000) + 1 liftplan: 1"],
    ["wide steps shifted many times", "threading: advance(take(satin(1024, 3), 1), 100000, 1, 1024) liftplan: 1"],
    ["wide steps repeated", "threading: take(satin(1024, 3), 1) * 100000 liftplan: 1"],
    ["wide tie-ups made and thrown away", "let f(k) = take(satin(1024, 3), 1) threading: each(f, 1 * 3000) liftplan: 1"],
    ["long sequences read and thrown away", "let a = 1 * 100000 let f(k) = take(point(a), 1) threading: each(f, a) liftplan: 1"],
    ["wide picks", "threading: 1 2 tieup: satin(1024, 3) treadling: take(satin(1024, 3), 1) * 100000"],
    ["different wide picks", "threading: 1 2 tieup: satin(1024, 3) treadling: satin(1024, 3)"],
    ["one sequence of many long ones", `threading: ${"1..100000 ".repeat(200)} liftplan: 1`],
    ["a cloth just short of two big repeats", "threading: 1..1000 * 2 liftplan: 1..1000 * 2 ends 3999 picks 3999"],
    ["a small piece of a big repeat", "threading: 1 2 * 50000 liftplan: 1 2 * 50000 ends 10 picks 10"],
    ["a wide lift plan", "threading: 1 2 liftplan: take(satin(1024, 3), 1) * 100000"],
  ];
  for (const [name, source] of hostile) {
    test(name, () => {
      within(4000, () => {
        const { draft } = compile(source);
        if (draft) check(draft);
      });
    });
  }

  test("long sequences read many times are counted as work", () => {
    const source = "let a = 1 * 100000 let f(k) = take(a, 1) threading: each(f, 1 * 60) liftplan: 1";
    assert.match(complaints(source)[0]!, /too much work/);
    assert.match(complaints(`let f(k) = take(1..100000, 1) threading: each(f, 1 * 60) liftplan: 1`)[0]!, /too much work/);
  });

  test("a wide step is no more work than its numbers", () => {
    const wide = Array.from({ length: 1000 }, (_, i) => i + 1).join("+");
    assert.equal(draftOf(`threading: 1..1000 liftplan: ${wide} ${`${wide} `.repeat(200)}`).shafts, 1000);
  });

  test("the limits are what the reference says", () => {
    assert.ok(compile("threading: 1..1000 * 2 liftplan: 1..1000 * 2").draft);
    assert.ok(!compile("threading: 1..1000 * 2 1 liftplan: 1..1000 * 2").draft);
    assert.ok(compile("threading: 1024 liftplan: 1024").draft);
    assert.ok(compile("threading: 1 * 100000 liftplan: 1").draft);
    assert.ok(!compile("threading: 1 * 100000 1 liftplan: 1").draft);
  });

  test("a count can come through a blank", () => {
    assert.equal(draftOf("let f(n) = 1 * n threading: f(2000) liftplan: 1").threading.length, 2000);
  });

  test("a repeat too big to check is refused", () => {
    assert.match(complaints("threading: (1 2) * 3000 liftplan: (1 2) * 3000")[0]!, /36,000,000 crossings to look at/);
  });

  test("colours that never line up ask for a size", () => {
    const source = "threading: 1..3 * 495 1..10 liftplan: 1 2 3 warp: indigo * 498 cream * 3";
    assert.match(complaints(source)[0]!, /colours every 501, so they only meet after 748,995/);
    assert.ok(compile(`${source} ends 400`).draft);
  });

  test("numbers have a ceiling", () => {
    assert.match(complaints("threading: 1025 liftplan: 1")[0]!, /shaft 1025 is too high/);
    assert.match(complaints("threading: 99999999999 liftplan: 1")[0]!, /too big/);
    assert.match(complaints("threading: 1 * 99999999 liftplan: 1")[0]!, /from 1 to 100,000/);
    assert.match(complaints("threading: 1 tieup: 1 * 2000 treadling: 1")[0]!, /2000 treadles, but the most is 1024/);
    assert.match(complaints("shafts 0 threading: 1 liftplan: 1")[0]!, /`shafts` can be from 1 to 1,024/);
    assert.match(complaints("threading: shift(1, 1, 5000) liftplan: 1")[0]!, /the most is 1024/);
  });
});

describe("the compiler on nonsense", () => {
  const PIECES = [
    "threading:", "tieup:", "treadling:", "liftplan:", "warp:", "weft:", "let", "draft", "shafts", "ends", "colour",
    "shed", "rising", "a", "b", "f(", "point(", "each(", "twill(", "2/2", "(", ")", ",", "=", ":", "*", "+", "..",
    "1", "2", "3", "0", "indigo", "#abc", '"text"', '"open', "\n", "//", "-", "é", "🧵", "interleave(", "take(",
  ];

  test("always answers, and every span is inside the file", () => {
    forRandomCases(4000, (random) => {
      const source = random.list(random.int(1, 30), () => random.pick(PIECES)).join(random.pick(["", " "]));
      const { draft, diagnostics } = compile(source);
      assert.ok(draft || diagnostics.some((d) => d.severity === "error"), source);
      for (const diagnostic of diagnostics) {
        const { span } = diagnostic;
        if (span) assert.ok(span.start >= 0 && span.start <= span.end && span.end <= source.length, source);
        formatDiagnostic(diagnostic, source, "x");
      }
    });
  });

  test("a good draft with one character changed never crashes", () => {
    const good = 'draft "Rose" let r = point(1..4) let u(k) = 1 k\nthreading: r * 2 u(3)\ntieup: twill(2/2)\ntreadling: r\nwarp: indigo * 2 #fff';
    forRandomCases(3000, (random) => {
      const at = random.int(0, good.length - 1);
      const source = good.slice(0, at) + random.pick(["", " ", "(", ")", "0", "9", "*", '"', "\n", "x"]) + good.slice(at + 1);
      const { draft, diagnostics } = compile(source);
      assert.ok(draft || diagnostics.some((d) => d.severity === "error"), source);
    });
  });
});

describe("weaving facts", () => {
  // From Griswold's table of satins, counting a move and its mirror image once.
  test("the number of satins on each number of shafts", () => {
    const table: Record<number, number[]> = {
      2: [], 3: [], 4: [], 5: [2], 6: [], 7: [2, 3], 8: [3], 9: [2, 4], 10: [3], 11: [2, 3, 4, 5], 12: [5],
      13: [2, 3, 4, 5, 6], 14: [3, 5], 15: [2, 4, 7], 16: [3, 5, 7], 17: [2, 3, 4, 5, 6, 7, 8], 18: [5, 7], 19: [2, 3, 4, 5, 6, 7, 8, 9], 20: [3, 7, 9],
      21: [2, 4, 5, 8, 10], 22: [3, 5, 7, 9], 23: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 24: [5, 7, 11],
    };
    for (const [shafts, moves] of Object.entries(table)) {
      const smaller = satinMoves(Number(shafts)).filter((move) => move <= Number(shafts) / 2);
      assert.deepEqual(smaller, moves, `${shafts} shafts`);
    }
  });

  test("a twill is called by the ratio it was written with", () => {
    forRandomCases(200, (random) => {
      const pairs = random.list(random.int(1, 3), () => [random.int(1, 4), random.int(1, 4)]);
      const turns = pairs.map((_, i) => [...pairs.slice(i), ...pairs.slice(0, i)].flat().join("/"));
      const shafts = pairs.flat().reduce((a, b) => a + b);
      const { structure, repeat } = check(draftOf(`threading: 1..${shafts} tieup: twill(${turns[0]}) treadling: 1..${shafts}`));
      if (repeat.ends < shafts || shafts === 2) return; // Such as 1/1/1/1, which is really 1/1.
      assert.ok(turns.some((turn) => structure === `${turn} twill`), `${turns[0]} is called ${structure}`);
    });
  });

  test("a satin's crossings never touch", () => {
    for (const [shafts, move] of [[5, 2], [7, 3], [8, 3], [8, 5], [12, 7]] as const) {
      const grid = weave(draftOf(`threading: 1..${shafts} tieup: sateen(${shafts}, ${move}) treadling: 1..${shafts}`));
      const raised = Array.from({ length: shafts }, (_, p) => grid.rowKey(p).indexOf("#"));
      assert.equal(new Set(raised).size, shafts);
      for (let p = 0; p < shafts; p++) {
        const step = Math.abs(raised[p]! - raised[(p + 1) % shafts]!);
        assert.ok(step !== 1 && step !== shafts - 1);
      }
    }
  });
});

test("edit distance", () => {
  assert.equal(editDistance("rose", "rose"), 0);
  assert.equal(editDistance("rsoe", "rose"), 1);
  assert.equal(editDistance("kitten", "sitting"), 3);
  assert.equal(editDistance("", "abc"), 3);
});
