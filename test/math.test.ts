import assert from "node:assert/strict";
import { test } from "node:test";
import { gcd, lcm } from "../src/core/math.ts";

test("gcd and lcm", () => {
  assert.equal(gcd(12, 18), 6);
  assert.equal(gcd(8, 3), 1);
  assert.equal(gcd(5, 0), 5);
  assert.equal(lcm(4, 6), 12);
  assert.equal(lcm(1, 7), 7);
});
