import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { check, describeCloth } from "../src/core/checks.ts";
import { clothSize, colourCounts, liftPlan, type Draft } from "../src/core/draft.ts";
import { findFloats } from "../src/core/floats.ts";
import { Grid, GridError } from "../src/core/grid.ts";
import { nameStructure, smallestRepeat, tabbyShafts } from "../src/core/structure.ts";
import { structureOf, TILED, weave } from "../src/core/weave.ts";
import { makeDraft, randomGrid, sets } from "./support/drafts.ts";
import { forRandomCases } from "./support/random.ts";

const twill = makeDraft({
  threading: sets(1, 2, 3, 4),
  lift: { kind: "treadles", tieup: sets([1, 2], [2, 3], [3, 4], [1, 4]), treadling: sets(1, 2, 3, 4) },
});

describe("weaving a draft", () => {
  test("a 2/2 twill steps along by one each pick", () => {
    assert.equal(weave(twill).toString(), "##..\n.##.\n..##\n#..#");
  });

  test("a sinking shed weaves the back of the same cloth", () => {
    const sinking = weave({ ...twill, shed: "sinking" });
    const rising = weave(twill);
    assert.ok(sinking.equals(new Grid(4, 4, (p, e) => !rising.warpUp(p, e))));
  });

  test("a lift plan weaves the same as the treadles it was taken from", () => {
    const plan = makeDraft({ ...twill, lift: { kind: "plan", plan: liftPlan(twill) } });
    assert.ok(weave(plan).equals(weave(twill)));
  });

  test("two treadles together lift the shafts of both", () => {
    const draft = makeDraft({
      threading: sets(1, 2, 3, 4),
      lift: { kind: "treadles", tieup: sets(1, 2, 3, 4), treadling: sets([1, 3], 0, [2, 3, 4]) },
    });
    assert.equal(weave(draft).toString(), "#.#.\n....\n.###");
  });

  test("an end on two shafts rises with either", () => {
    const draft = makeDraft({
      threading: sets([1, 2], 1, 2),
      lift: { kind: "plan", plan: sets(1, 2) },
    });
    assert.equal(weave(draft).toString(), "##.\n#.#");
  });

  test("the cloth is as big as it takes for structure and colours to meet", () => {
    assert.deepEqual(clothSize({ ...twill, warp: Array(6).fill("#000000") }), { ends: 12, picks: 4 });
    assert.deepEqual(clothSize({ ...twill, weft: Array(6).fill("#ffffff") }), { ends: 4, picks: 12 });
    assert.deepEqual(clothSize({ ...twill, ends: 50, picks: 9 }), { ends: 50, picks: 9 });
  });

  test("colours are counted over the whole cloth", () => {
    const counts = colourCounts(["#111111", "#111111", "#222222"], 7);
    assert.deepEqual([...counts], [["#111111", 5], ["#222222", 2]]);
  });
});

describe("grids as text", () => {
  test("reads several notations", () => {
    const grid = Grid.parse("X.x\n0 1 0\n#-#");
    assert.equal(grid.toString(), "#.#\n.#.\n#.#");
  });

  test("explains what is wrong", () => {
    assert.throws(() => Grid.parse("  \n"), GridError);
    assert.throws(() => Grid.parse("#.#\n\n#."), /line 3 has 2 squares, but the first row has 3/);
    assert.throws(() => Grid.parse("#.\n#o"), /line 2 has "o"/);
  });
});

describe("floats", () => {
  const lengths = (grid: Grid, tiling = TILED): number[] => [...findFloats(grid, tiling)].map((f) => f.length);

  test("every float in a 2/2 twill is two long", () => {
    assert.deepEqual(new Set(lengths(weave(twill))), new Set([2]));
  });

  test("a five-shaft satin floats over four", () => {
    const satin = Grid.parse("#....\n...#.\n.#...\n....#\n..#..");
    assert.deepEqual(new Set(lengths(satin)), new Set([1, 4]));
  });

  test("floats run on into the next repeat", () => {
    const grid = Grid.parse("#..#\n.##.");
    const pick1 = [...findFloats(grid, TILED)].filter((f) => f.thread === "pick" && f.number === 1);
    assert.deepEqual(pick1.map((f) => [f.start, f.length, f.side]), [[2, 2, "face"], [4, 2, "back"]]);
    const edge = [...findFloats(grid, { acrossEnds: false, acrossPicks: true })].filter(
      (f) => f.thread === "pick" && f.number === 1,
    );
    assert.deepEqual(edge.map((f) => [f.start, f.length]), [[1, 1], [2, 2], [4, 1]]);
  });

  test("a thread that is never caught floats forever", () => {
    const floats = [...findFloats(Grid.parse("##\n.#"), TILED)];
    assert.deepEqual(floats.find((f) => f.thread === "end" && f.number === 2)?.length, Infinity);
  });

  test("the floats of every thread add up to its length", () => {
    forRandomCases(500, (random) => {
      const grid = randomGrid(random, 9, 9);
      const total = lengths(grid, { acrossEnds: random.bool(), acrossPicks: random.bool() }).filter(isFinite);
      const constant = [...findFloats(grid, TILED)].filter((f) => f.length === Infinity);
      if (constant.length > 0) return;
      assert.equal(total.reduce((a, b) => a + b, 0), 2 * grid.ends * grid.picks);
    });
  });
});

describe("naming a structure", () => {
  const named: [string, string | undefined][] = [
    ["#.\n.#", "plain weave"],
    [".#.#\n#.#.", "plain weave"],
    ["##..\n##..\n..##\n..##", "2/2 basket weave"],
    ["#..#\n.##.\n.##.\n#..#", "2/2 basket weave"],
    ["###...\n###...\n...###\n...###", "3/2 basket weave"],
    ["#.\n#.\n.#\n.#", "2/2 warp rib"],
    ["##..\n..##", "2/2 weft rib"],
    ["##.\n.##\n#.#", "2/1 twill"],
    ["#..\n.#.\n..#", "1/2 twill"],
    ["##..\n.##.\n..##\n#..#", "2/2 twill"],
    ["..##\n.##.\n##..\n#..#", "2/2 twill"],
    ["#....\n..#..\n....#\n.#...\n...#.", "5-shaft sateen, move 2"],
    [".####\n###.#\n#.###\n####.\n##.##", "5-shaft satin, move 2"],
    ["##..\n..##\n.##.\n#..#", undefined],
    ["#", undefined],
    ["#.\n#.", undefined],
  ];
  for (const [text, name] of named) {
    test(`${name ?? "no name"}: ${text.replaceAll("\n", " ")}`, () => {
      assert.equal(nameStructure(smallestRepeat(Grid.parse(text))), name);
    });
  }

  test("a twill keeps its name wherever it starts", () => {
    const line = "###.#...";
    for (let start = 0; start < 8; start++) {
      for (const direction of [1, 7]) {
        const grid = new Grid(8, 8, (p, e) => line[(p * direction + e + start) % 8] === "#");
        assert.equal(nameStructure(grid), "3/1/1/3 twill");
      }
    }
  });

  test("a nearly plain cloth is looked at quickly", () => {
    const start = performance.now();
    const grid = new Grid(1999, 1999, (p, e) => p === 1998 && e === 1998);
    assert.equal(nameStructure(grid), undefined);
    assert.ok(performance.now() - start < 3000);
  });

  test("the smallest repeat is only as small as the tiling allows", () => {
    const grid = new Grid(8, 8, (p, e) => (p + e) % 4 < 2);
    const repeat = smallestRepeat(grid, { acrossEnds: true, acrossPicks: false });
    assert.deepEqual([repeat.picks, repeat.ends], [8, 4]);
  });

  test("the smallest repeat is found inside a larger one", () => {
    const grid = new Grid(12, 8, (p, e) => (p + e) % 4 < 2);
    const repeat = smallestRepeat(grid);
    assert.deepEqual([repeat.picks, repeat.ends], [4, 4]);
  });
});

describe("plain weave on a threading", () => {
  const threaded = (...shafts: number[]) => makeDraft({ threading: sets(...shafts), lift: twill.lift });

  test("a straight threading weaves plain on odd against even", () => {
    assert.deepEqual(tabbyShafts(twill), [[1, 3], [2, 4]]);
  });

  test("a threading that puts neighbours on alike shafts cannot", () => {
    assert.equal(tabbyShafts(threaded(1, 1, 2, 2)), undefined);
    assert.equal(tabbyShafts(threaded(1, 2, 3)), undefined);
  });

  test("an odd number of ends is fine when it does not repeat", () => {
    assert.deepEqual(tabbyShafts({ ...threaded(1, 2, 3), ends: 3 }), [[1, 3], [2]]);
    assert.equal(tabbyShafts({ ...threaded(1, 2, 3), ends: 4 }), undefined);
    assert.deepEqual(tabbyShafts({ ...threaded(1, 2, 1, 1), ends: 3 }), [[1], [2]]);
  });

  test("a shaft shared by neighbours does not matter if each has one of its own", () => {
    const draft = makeDraft({ threading: sets([1, 3], [2, 3]), lift: twill.lift });
    assert.deepEqual(tabbyShafts(draft), [[1], [2]]);
  });
});

describe("the report", () => {
  test("a sound cloth has no problems", () => {
    const report = check({ ...twill, maxFloat: 2 });
    assert.deepEqual(report.problems, []);
    assert.equal(report.structure, "2/2 twill");
    assert.equal(report.warpShare, 0.5);
    assert.equal(report.longest.endFace?.length, 2);
  });

  test("double weave is reported with both layers", () => {
    const double = makeDraft({
      threading: sets(1, 2, 3, 4),
      lift: { kind: "treadles", tieup: sets(1, [1, 2, 3], 3, [1, 3, 4]), treadling: sets(1, 2, 3, 4) },
    });
    const report = check(double);
    assert.equal(report.holdsTogether, false);
    assert.equal(report.problems.length, 1);
    assert.match(
      report.problems[0]!.message,
      /2 separate layers \(top: ends 1 and 3 with picks 1 and 3; bottom: ends 2 and 4 with picks 2 and 4\)/,
    );
  });

  test("layers that are meant are not a problem, and missing ones are", () => {
    const double = makeDraft({
      threading: sets(1, 2, 3, 4),
      lift: { kind: "treadles", tieup: sets(1, [1, 2, 3], 3, [1, 3, 4]), treadling: sets(1, 2, 3, 4) },
    });
    assert.deepEqual(check({ ...double, layers: 2 }).problems, []);
    assert.match(check({ ...double, layers: 3 }).problems[0]!.help, /asks for 3/);
    assert.match(check({ ...twill, layers: 2 }).problems[0]!.message, /asks for 2 separate layers, but they are joined/);
  });

  test("threads that are all loose are not layers of cloth", () => {
    const report = check(makeDraft({ threading: sets(1, 1), lift: { kind: "plan", plan: sets(1, 1) } }));
    assert.deepEqual(report.problems.map((p) => p.kind), ["loose", "loose"]);
    assert.equal(check(makeDraft({ threading: sets(1), lift: { kind: "plan", plan: sets(1) }, layers: 2 })).problems.length, 2);
  });

  test("says in a few words what became of the cloth", () => {
    const double = makeDraft({
      threading: sets(1, 2, 3, 4),
      lift: { kind: "treadles", tieup: sets(1, [1, 2, 3], 3, [1, 3, 4]), treadling: sets(1, 2, 3, 4) },
    });
    const say = (draft: Draft): string => describeCloth(check(draft), draft);
    assert.equal(say(twill), "holds together");
    assert.equal(say(double), "does not hold together");
    assert.equal(say({ ...double, layers: 2 }), "2 separate layers, as asked");
    assert.equal(say({ ...double, layers: 2, maxFloat: 1 }), "2 separate layers, as asked");
    assert.equal(say({ ...double, layers: 3 }), "does not hold together");
  });

  test("a float over the edge of the repeat comes with a hint", () => {
    // A point twill written out in full, with an end added to finish it.
    const full = makeDraft({ ...twill, threading: sets(1, 2, 3, 4, 3, 2, 1, 2, 3, 4, 3, 2, 1), maxFloat: 3 });
    assert.match(check(full).problems[0]!.help, /if 13 ends is the whole cloth, add `ends 13`/);
    // That would be no help to someone who has already said how large the cloth is.
    assert.match(check({ ...full, ends: 26 }).problems[0]!.help, /a long float snags/);
    assert.deepEqual(check({ ...full, ends: 13 }).problems, []);
  });

  test("the repeat is the draft's, whatever the size of the cloth, and colours can lengthen it", () => {
    const striped = { ...twill, warp: ["#111111", "#111111", "#222222"] };
    for (const size of [{}, { ends: 4, picks: 4 }, { ends: 7 }, { ends: 80, picks: 80 }]) {
      const report = check({ ...striped, ...size });
      assert.deepEqual(report.repeat, { ends: 4, picks: 4 });
      assert.deepEqual(report.patternRepeat, { ends: 12, picks: 4 });
      assert.equal(report.structure, "2/2 twill");
    }
  });

  test("a loose end is called that, not a layer", () => {
    const report = check(makeDraft({ threading: sets(1, 2, 3), lift: { kind: "plan", plan: sets(1, 2) } }));
    assert.deepEqual(report.problems.map((p) => p.message), ["end 3 is never caught by the weft"]);
  });

  test("floats over the limit are counted and the longest is named", () => {
    const report = check({ ...twill, maxFloat: 1 });
    assert.equal(report.problems.length, 2);
    assert.match(report.problems[0]!.message, /^8 warp floats are longer than 1; the longest is end 1 across 2 picks/);
  });

  test("a cloth of less than two repeats is looked at as it is", () => {
    const { tiling } = structureOf({ ...twill, ends: 4 });
    assert.deepEqual(tiling, { acrossEnds: false, acrossPicks: true });
    assert.deepEqual(structureOf({ ...twill, picks: 7 }).tiling, { acrossEnds: true, acrossPicks: false });
    assert.deepEqual(structureOf({ ...twill, picks: 8, ends: 8 }).tiling, TILED);
    assert.equal(structureOf({ ...twill, ends: 3 }).grid.ends, 3);
    assert.equal(structureOf({ ...twill, ends: 5 }).grid.ends, 5);
    assert.equal(structureOf({ ...twill, ends: 8 }).grid.ends, 4);
  });

  test("floats of a finite cloth are those it really has", () => {
    // The float of three only happens where one whole repeat meets another.
    const lift = { kind: "plan", plan: sets([1, 2, 4], [2, 3], [1, 3], [3, 4]) } as const;
    const draft = makeDraft({ threading: sets(1, 2, 3, 4), lift, maxFloat: 2 });
    for (const ends of [4, 5, 6, 7, 8, 9, 12]) {
      const whole = weave(draft, 40, ends);
      const longest = Math.max(
        ...[...findFloats(whole, { acrossEnds: false, acrossPicks: true })].filter((f) => f.thread === "pick").map((f) => f.length),
      );
      const { pickFace, pickBack } = check({ ...draft, ends }).longest;
      assert.equal(Math.max(pickFace?.length ?? 0, pickBack?.length ?? 0), longest, `${ends} ends`);
    }
  });

  test("a simple structure is named if there is a whole repeat of it", () => {
    assert.equal(check({ ...twill, ends: 6, picks: 4 }).structure, "2/2 twill");
    assert.equal(check({ ...twill, ends: 3 }).structure, undefined);
  });

  test("an uncaught thread is not also a long float", () => {
    const loose = makeDraft({ threading: sets(3, 1, 2, 3), lift: { kind: "plan", plan: sets(1, 2) }, maxFloat: 1, picks: 2 });
    const report = check(loose);
    assert.deepEqual(report.problems.map((p) => p.message), ["ends 1 and 4 are never caught by the weft", "2 weft floats are longer than 1; the longest is pick 1 across 3 ends from end 3, on the face"]);
    assert.equal(report.longest.endBack?.length, 1);
  });

  test("a thread lying between two cloths is loose but not uncaught", () => {
    // Plain cloth above plain cloth, with a fifth pick between them.
    const draft = makeDraft({
      threading: sets(1, 3, 2, 4),
      lift: { kind: "plan", plan: sets(1, [1, 2, 3], 2, [1, 2, 4], [1, 2]) },
    });
    const messages = check(draft).problems.map((p) => p.message);
    assert.equal(messages[0], "pick 5 is not woven in, and can be pulled out");
    assert.match(messages[1]!, /2 separate layers/);
  });
});
