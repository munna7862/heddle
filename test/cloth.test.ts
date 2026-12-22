import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { check } from "../src/core/checks.ts";
import { clothSize, colourCounts, liftPlan } from "../src/core/draft.ts";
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
      assert.equal(nameStructure(Grid.parse(text)), name);
    });
  }

  test("a twill keeps its name wherever it starts", () => {
    const line = "###.#...";
    for (let start = 0; start < 8; start++) {
      const grid = new Grid(8, 8, (p, e) => line[(p + e + start) % 8] === "#");
      assert.equal(nameStructure(grid), "3/1/1/3 twill");
    }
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
    assert.deepEqual(tabbyShafts(twill, TILED), [[1, 3], [2, 4]]);
  });

  test("a threading that puts neighbours on alike shafts cannot", () => {
    assert.equal(tabbyShafts(threaded(1, 1, 2, 2), TILED), undefined);
    assert.equal(tabbyShafts(threaded(1, 2, 3), TILED), undefined);
  });

  test("an odd number of ends is fine when it does not repeat", () => {
    assert.deepEqual(tabbyShafts(threaded(1, 2, 3), { acrossEnds: false, acrossPicks: true }), [[1, 3], [2]]);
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

  test("a loose end is called that, not a layer", () => {
    const report = check(makeDraft({ threading: sets(1, 2, 3), lift: { kind: "plan", plan: sets(1, 2) } }));
    assert.deepEqual(report.problems.map((p) => p.message), ["end 3 is never caught by the weft"]);
  });

  test("floats over the limit are counted and the longest is named", () => {
    const report = check({ ...twill, maxFloat: 1 });
    assert.equal(report.problems.length, 2);
    assert.match(report.problems[0]!.message, /^8 warp floats are longer than 1; the longest is end 1 across 2 picks/);
  });

  test("a cloth of one repeat does not wrap", () => {
    const { tiling } = structureOf({ ...twill, ends: 4 });
    assert.deepEqual(tiling, { acrossEnds: false, acrossPicks: true });
    assert.equal(structureOf({ ...twill, ends: 3 }).grid.ends, 3);
    assert.equal(structureOf({ ...twill, ends: 5 }).grid.ends, 4);
  });
});
