import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { liftPlan, numberSet, type Draft, type NumberSet } from "../src/core/draft.ts";
import { Grid } from "../src/core/grid.ts";
import { leadingRepeat } from "../src/core/repeat.ts";
import { draftFromGrid, reduceTreadles } from "../src/core/solve.ts";
import { weave } from "../src/core/weave.ts";
import { compile } from "../src/lang/compiler.ts";
import { shorten, toSource } from "../src/lang/emit.ts";
import { makeDraft, randomDraft, randomGrid, sets } from "./support/drafts.ts";
import { forRandomCases, Random } from "./support/random.ts";

describe("from a drawdown to a draft", () => {
  test("weaves the same cloth", () => {
    forRandomCases(1000, (random) => {
      const grid = randomGrid(random, 12, 12);
      assert.ok(weave(draftFromGrid(grid)).equals(grid), `\n${grid}`);
    });
  });

  test("a straight threading is found for a twill", () => {
    const draft = draftFromGrid(Grid.parse("##..\n.##.\n..##\n#..#"));
    assert.equal(toSource(draft), "threading: 1..4\ntieup:     1+2 2+3 3+4 1+4\ntreadling: 1..4\n");
  });

  test("no draft with fewer shafts can weave it", () => {
    // Try every threading of up to five ends on one shaft fewer: some two ends that
    // differ must share a shaft, so none can work.
    forRandomCases(200, (random) => {
      const grid = randomGrid(random, 4, 5);
      const { shafts } = draftFromGrid(grid);
      if (shafts === 1) return;
      const fewer = shafts - 1;
      for (let code = 0; code < fewer ** grid.ends; code++) {
        const threading = Array.from({ length: grid.ends }, (_, e) => Math.floor(code / fewer ** e) % fewer);
        const fits = threading.every((shaft, e) => grid.columnKey(e) === grid.columnKey(threading.indexOf(shaft)));
        assert.ok(!fits);
      }
    });
  });
});

describe("fewest treadles", () => {
  const withLifts = (lifts: NumberSet[]): Draft =>
    makeDraft({ threading: sets(1, 2, 3, 4, 5, 6), lift: { kind: "plan", plan: lifts } });
  const treadlesFor = (lifts: NumberSet[]): number => reduceTreadles(withLifts(lifts)).draft.treadles;

  // The worked example in McLarnan's notes on the treadle reducer, whose shafts count from 0.
  const EXAMPLE = [[1, 3], [0, 2, 3, 5], [2, 3, 4, 5], [1, 3, 4, 5], [1, 2, 4, 5], [1, 2, 3]].map((lift) =>
    lift.map((shaft) => shaft + 1),
  );

  test("matches a published example", () => {
    const { draft, proven } = reduceTreadles(withLifts(EXAMPLE));
    assert.equal(draft.treadles, 5);
    assert.ok(proven);
    assert.deepEqual(liftPlan(draft), EXAMPLE);
  });

  test("plain weave and a 2/2 twill together need four treadles", () => {
    assert.equal(treadlesFor(sets([1, 3], [2, 4], [1, 2], [2, 3], [3, 4], [1, 4])), 4);
  });

  test("lifting nothing needs no treadle", () => {
    const { draft } = reduceTreadles(withLifts(sets(0, 1, 0)));
    assert.deepEqual(draft.lift.kind === "treadles" && draft.lift.treadling, [[], [1], []]);
    assert.equal(treadlesFor(sets(0)), 1);
  });

  test("weaves the same cloth, never on more treadles than lifts, with at most two pressed", () => {
    forRandomCases(300, (random) => {
      const grid = randomGrid(random, 10, 8);
      const before = draftFromGrid(grid);
      const { draft } = reduceTreadles(before);
      assert.ok(weave(draft).equals(grid));
      assert.ok(draft.treadles <= before.treadles);
      assert.ok(draft.lift.kind === "treadles" && draft.lift.treadling.every((pressed) => pressed.length <= 2));
    });
  });

  test("agrees with trying every tie-up", () => {
    forRandomCases(150, (random) => {
      const shafts = random.int(2, 4);
      const lifts = random.list(random.int(1, 6), () => random.int(1, 2 ** shafts - 1));
      const asSets = lifts.map((bits) => Array.from({ length: shafts }, (_, i) => i + 1).filter((s) => (bits >> (s - 1)) & 1));
      const { draft, proven } = reduceTreadles(withLifts(asSets));
      assert.ok(proven);
      assert.equal(draft.treadles, fewestByForce(lifts, shafts), JSON.stringify(asSets));
    });
  });

  test("gives its best answer when stopped early, and says so", () => {
    const { draft, proven } = reduceTreadles(withLifts(EXAMPLE), 3);
    assert.equal(proven, false);
    assert.deepEqual(liftPlan(draft), EXAMPLE);
  });

  test("is never worse than a draft that already presses two at most", () => {
    forRandomCases(400, (random) => {
      const treadles = random.int(2, 6);
      const draft = makeDraft({
        threading: sets(1, 2, 3, 4, 5, 6),
        lift: {
          kind: "treadles",
          tieup: random.list(treadles, () => [1, 2, 3, 4, 5, 6].filter(() => random.bool())),
          treadling: random.list(random.int(1, 14), () => numberSet([random.int(1, treadles), random.int(1, treadles)])),
        },
      });
      // Both with the time to finish and without.
      for (const limit of [undefined, 500]) {
        const { draft: after } = reduceTreadles(draft, limit);
        assert.ok(after.treadles <= draft.treadles);
        assert.ok(weave(after).equals(weave(draft)));
        assert.equal(after.treadles, after.lift.kind === "treadles" && after.lift.tieup.length);
      }
    });
  });

  // Each of these once took from ten seconds to a minute.
  const large: [string, () => NumberSet[]][] = [
    ["lifts inside one another", () => Array.from({ length: 300 }, (_, i) => Array.from({ length: i + 1 }, (_, s) => s + 1))],
    ["wide lifts that nearly match", () => {
      const twill = (width: number): NumberSet[] =>
        Array.from({ length: 1024 }, (_, i) => Array.from({ length: width }, (_, s) => ((i + s) % 1024) + 1).sort((a, b) => a - b));
      return twill(512);
    }],
    ["thousands of different picks", () => {
      const random = new Random(1);
      return random.list(8000, () => Array.from({ length: 16 }, (_, s) => s + 1).filter(() => random.bool()));
    }],
  ];
  for (const [name, lifts] of large) {
    test(`stops in time for ${name}`, () => {
      const draft = makeDraft({ threading: sets(1), lift: { kind: "plan", plan: lifts() } });
      const start = performance.now();
      const reduced = reduceTreadles(draft);
      assert.ok(performance.now() - start < 6000, `took ${Math.round(performance.now() - start)} ms`);
      assert.deepEqual(liftPlan(reduced.draft), liftPlan(draft));
    });
  }

  test("a large draft is answered in reasonable time", () => {
    const lifts = Array.from({ length: 60 }, (_, i) => Array.from({ length: 24 }, (_, s) => s + 1).filter((s) => (i * s * 7 + s * s) % 5 < 2));
    const start = performance.now();
    const { draft } = reduceTreadles(makeDraft({ threading: sets(1), lift: { kind: "plan", plan: lifts } }));
    assert.deepEqual(liftPlan(draft), lifts);
    assert.ok(performance.now() - start < 5000, `took ${performance.now() - start} ms`);
  });
});

/** The fewest treadles that make each lift alone or in pairs, by trying every set of treadles. */
function fewestByForce(lifts: readonly number[], shafts: number): number {
  const wanted = [...new Set(lifts)];
  const canMake = (treadles: readonly number[]): boolean =>
    wanted.every((lift) => treadles.some((a) => treadles.some((b) => (a | b) === lift)));
  const choose = (count: number, from: number, chosen: number[]): boolean => {
    if (count === 0) return canMake(chosen);
    for (let treadle = from; treadle < 2 ** shafts; treadle++) {
      if (choose(count - 1, treadle + 1, [...chosen, treadle])) return true;
    }
    return false;
  };
  for (let count = 1; ; count++) if (choose(count, 1, [])) return count;
}

describe("writing Heddle source", () => {
  const cases: [string, string][] = [
    ["1 2 3 4", "1..4"],
    ["4 3 2 1", "4..1"],
    ["1 2", "1 2"],
    ["1 1 1", "1 * 3"],
    ["1 2 1 2 1 2", "(1 2) * 3"],
    ["1 2 3 4 1 2 3 4", "1..4 * 2"],
    ["1 2 3 4 3 2", "point(1..4)"],
    ["1 2 3 4 3 2 1", "mirror(1..4)"],
    ["1 2 3 4 3 2 1 2 3 4 3 2", "point(1..4) * 2"],
    ["1 3 1 3 1 3 2 4 2 4 2 4", "(1 3) * 3 (2 4) * 3"],
    ["1+2 1+2 1+2 0", "1+2 * 3 0"],
    ["7", "7"],
  ];
  for (const [steps, text] of cases) test(steps, () => assert.equal(shorten(steps.split(" ")), text));

  test("reading it back gives the same draft", () => {
    forRandomCases(1500, (random) => {
      const draft = randomDraft(random);
      const source = toSource(draft);
      const { draft: again, diagnostics } = compile(source);
      assert.deepEqual(diagnostics.filter((d) => d.severity === "error"), [], source);
      assert.deepEqual(again, draft, source);
    });
  });

  test("long lines are wrapped", () => {
    forRandomCases(100, (random) => {
      for (const line of toSource(randomDraft(random)).split("\n")) assert.ok(line.length <= 78, line);
    });
  });

  test("line breaks in a title do not break the file", () => {
    const draft = makeDraft({ threading: sets(1, 2), lift: { kind: "plan", plan: sets(1, 2) }, title: "One\r\ntwo" });
    assert.equal(compile(toSource(draft)).draft?.title, "One two");
  });

  test("a hundred thousand steps are written quickly", () => {
    const steps = Array.from({ length: 100_000 }, (_, i) => String(((i * i) % 7) + (i % 5) + 1));
    const start = performance.now();
    shorten([...steps, "9"]);
    assert.ok(performance.now() - start < 3000);
  });

  test("where a list starts again", () => {
    assert.equal(leadingRepeat([1, 2, 3, 1, 2, 3, 1]), 3);
    assert.equal(leadingRepeat([1, 2, 3]), 3);
    assert.equal(leadingRepeat([1, 1, 1]), 1);
    assert.equal(leadingRepeat([1]), 1);
  });
});
