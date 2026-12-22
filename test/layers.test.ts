import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { Grid } from "../src/core/grid.ts";
import { findLayers } from "../src/core/layers.ts";
import { gridFromBits, randomGrid } from "./support/drafts.ts";
import { bruteForceHoldsTogether, claphamHoldsTogether } from "./support/oracles.ts";
import { forRandomCases } from "./support/random.ts";

const holds = (grid: Grid): boolean => findLayers(grid).length === 1;

describe("layers", () => {
  test("plain weave is one cloth", () => {
    assert.deepEqual(findLayers(Grid.parse("#.\n.#")), [{ ends: [1, 2], picks: [1, 2] }]);
  });

  test("double weave is two cloths, named from the top down", () => {
    // Ends 1 and 3 with picks 1 and 3 weave plain cloth above ends 2 and 4 with picks 2 and 4.
    const grid = Grid.parse(`
      #...
      ###.
      ..#.
      #.##
    `);
    assert.deepEqual(findLayers(grid), [
      { ends: [1, 3], picks: [1, 3] },
      { ends: [2, 4], picks: [2, 4] },
    ]);
  });

  test("an end that is never caught is a layer of its own", () => {
    assert.deepEqual(findLayers(Grid.parse("#.#\n.##")), [
      { ends: [3], picks: [] },
      { ends: [1, 2], picks: [1, 2] },
    ]);
  });

  test("a cloth thousands of threads wide does not overflow the stack", () => {
    const grid = new Grid(2, 20000, (p, e) => (p + e) % 2 === 0);
    assert.equal(findLayers(grid).length, 1);
    // A twill makes one very long chain of threads.
    const twill = new Grid(1500, 1500, (p, e) => (p + e) % 1500 < 2);
    assert.equal(findLayers(twill).length, 1);
  });
});

describe("layers against published counts", () => {
  // A census of all 65,536 grids of 4 by 4: 22,874 leave no thread uncaught
  // (OEIS A283624), and 144 of those still fall apart, leaving 22,730.
  test("4 by 4 grids", () => {
    let holding = 0;
    let caught = 0;
    for (let bits = 0; bits < 65536; bits++) {
      const grid = gridFromBits(4, 4, bits);
      const isCaught = noThreadIsConstant(grid);
      const isHeld = holds(grid);
      if (isCaught) caught++;
      if (isHeld) holding++;
      assert.ok(isCaught || !isHeld, "a cloth with an uncaught thread cannot hold together");
    }
    assert.equal(caught, 22874);
    assert.equal(holding, 22730);
  });

  test("2 by 2 and 3 by 3 grids", () => {
    const count = (n: number): number =>
      Array.from({ length: 2 ** (n * n) }, (_, bits) => gridFromBits(n, n, bits)).filter(holds).length;
    assert.equal(count(2), 2);
    assert.equal(count(3), 102);
  });

  // Rasmussen (2008), Theorems 4 and 5: three-shaft blocks with no two threads
  // alike and none uncaught. She counts them by length and proves that all hold.
  test("three-shaft blocks", () => {
    const expected = new Map([[3, 84], [4, 360], [5, 720], [6, 720]]);
    for (const [picks, count] of expected) {
      let found = 0;
      for (let bits = 0; bits < 2 ** (picks * 3); bits++) {
        const grid = gridFromBits(picks, 3, bits);
        if (!noThreadIsConstant(grid) || !allDifferent(grid)) continue;
        found++;
        assert.ok(holds(grid));
      }
      assert.equal(found, count, `${picks} picks`);
    }
  });
});

describe("layers against other methods", () => {
  test("agrees with Clapham's row and column sums", () => {
    forRandomCases(3000, (random) => {
      const grid = randomGrid(random, 14, 14);
      assert.equal(holds(grid), claphamHoldsTogether(grid), `\n${grid}`);
    });
  });

  test("agrees with trying every split", () => {
    forRandomCases(300, (random) => {
      const grid = randomGrid(random, 5, 5);
      assert.equal(holds(grid), bruteForceHoldsTogether(grid), `\n${grid}`);
    });
  });

  test("each layer lies wholly above the ones after it, and is one cloth itself", () => {
    forRandomCases(1000, (random) => {
      const grid = randomGrid(random, 10, 10);
      const layers = findLayers(grid);
      const count = layers.reduce((sum, layer) => sum + layer.ends.length + layer.picks.length, 0);
      assert.equal(count, grid.ends + grid.picks);
      for (const [i, upper] of layers.entries()) {
        for (const lower of layers.slice(i + 1)) {
          for (const e of upper.ends) for (const p of lower.picks) assert.ok(grid.warpUp(p - 1, e - 1));
          for (const p of upper.picks) for (const e of lower.ends) assert.ok(!grid.warpUp(p - 1, e - 1));
        }
        if (upper.ends.length + upper.picks.length > 1) {
          const alone = new Grid(upper.picks.length, upper.ends.length, (p, e) =>
            grid.warpUp(upper.picks[p]! - 1, upper.ends[e]! - 1),
          );
          assert.ok(claphamHoldsTogether(alone));
        }
      }
    });
  });

  test("one repeat gives the same answer as several", () => {
    forRandomCases(500, (random) => {
      const grid = randomGrid(random, 6, 6);
      const tiled = new Grid(grid.picks * 2, grid.ends * 3, (p, e) => grid.warpUp(p % grid.picks, e % grid.ends));
      // A single uncaught thread becomes several, so only the yes or no is the same.
      if (grid.ends + grid.picks > 2) assert.equal(holds(grid), holds(tiled));
    });
  });
});

function noThreadIsConstant(grid: Grid): boolean {
  const mixed = (key: string): boolean => key.includes("#") && key.includes(".");
  return rows(grid).every(mixed) && columns(grid).every(mixed);
}

function allDifferent(grid: Grid): boolean {
  return new Set(rows(grid)).size === grid.picks && new Set(columns(grid)).size === grid.ends;
}

const rows = (grid: Grid): string[] => Array.from({ length: grid.picks }, (_, p) => grid.rowKey(p));
const columns = (grid: Grid): string[] => Array.from({ length: grid.ends }, (_, e) => grid.columnKey(e));
