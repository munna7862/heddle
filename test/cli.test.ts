import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(new URL("../src/cli.ts", import.meta.url));
const TWILL = 'draft "Twill"\nthreading: 1..4\ntieup: twill(2/2)\ntreadling: 1..4\n';

function heddle(args: string[], input = ""): { status: number | null; out: string; err: string } {
  const { status, stdout, stderr } = spawnSync(process.execPath, [CLI, ...args], { input, encoding: "utf8" });
  return { status, out: stdout, err: stderr };
}

describe("the command line", { concurrency: 4 }, () => {
  let folder = "";
  before(() => {
    folder = mkdtempSync(join(tmpdir(), "heddle-"));
    writeFileSync(join(folder, "twill.heddle"), TWILL);
  });
  after(() => rmSync(folder, { recursive: true }));

  test("check says what the cloth is, and succeeds", () => {
    const { status, out, err } = heddle(["check", join(folder, "twill.heddle")]);
    assert.equal(status, 0);
    assert.equal(err, "");
    assert.match(out, /^Twill\n/);
    assert.match(out, /Structure +2\/2 twill/);
    assert.match(out, /Cloth +holds together/);
  });

  test("check fails for a cloth in two layers", () => {
    const { status, out } = heddle(["check", "-"], "threading: 1..4 tieup: 1 1+2+3 3 1+3+4 treadling: 1..4");
    assert.equal(status, 1);
    assert.match(out, /problem: the cloth comes off the loom as 2 separate layers/);
  });

  test("check fails for a mistake, and points at it", () => {
    const { status, out, err } = heddle(["check", "-"], "threading: 1 2 thre\nliftplan: 1 2");
    assert.equal(status, 1);
    assert.equal(out, "");
    assert.match(err, /--> standard input:1:16/);
  });

  test("check reports as JSON", () => {
    const good = heddle(["check", "--json", join(folder, "twill.heddle")]);
    assert.equal(good.status, 0);
    const { ok, diagnostics, report } = JSON.parse(good.out);
    assert.deepEqual([ok, diagnostics, report.structure, report.holdsTogether], [true, [], "2/2 twill", true]);
    const bad = heddle(["check", "--json", "-"], "nonsense");
    assert.equal(bad.status, 1);
    assert.equal(JSON.parse(bad.out).ok, false);
    assert.equal(JSON.parse(bad.out).report, null);
  });

  test("draw writes a file or the screen", () => {
    const file = join(folder, "cloth.svg");
    const { status, out, err } = heddle(["draw", join(folder, "twill.heddle"), "--view", "cloth", "--ends", "9", "-o", file]);
    assert.deepEqual([status, out], [0, ""]);
    assert.match(err, /^Wrote /);
    assert.match(readFileSync(file, "utf8"), /^<svg .*\n<title>Cloth of Twill, 9 ends by 48 picks/);
    assert.match(heddle(["draw", "-", "--view", "back"], TWILL).out, /<title>Back of the cloth of Twill/);
  });

  test("a WIF file goes out and comes back", () => {
    const wif = heddle(["wif", "-"], TWILL).out;
    assert.match(wif, /^\[WIF\]\r\n/);
    const { status, out } = heddle(["import", "-"], wif);
    assert.equal(status, 0);
    assert.match(out, /threading: 1\.\.4\ntieup: +1\+2 2\+3 3\+4 1\+4\n/);
  });

  test("solve, treadles, show and steps work together", () => {
    const solved = heddle(["solve", "-"], "##..\n.##.\n..##\n#..#\n");
    assert.match(solved.err, /4 shafts and 4 treadles/);
    assert.equal(solved.out.split("\n")[0], "threading: 1..4");
    const fewer = heddle(["treadles", "-"], "threading: 1..4 tieup: 1+3 2+4 twill(2/2) treadling: 1..6");
    assert.match(fewer.err, /4 treadles, from 6\. No fewer would do, pressing at most two at a time\./);
    assert.match(heddle(["show", "-", "--first-end", "left"], fewer.out).out, /^· · · ■/);
    assert.match(heddle(["steps", "-"], fewer.out).out, /^# Weaving instructions/);
  });

  test("mistakes in the command are explained", () => {
    const fails = (args: string[], message: RegExp): void => {
      const { status, out, err } = heddle(args, TWILL);
      assert.deepEqual([status, out], [2, ""], args.join(" "));
      assert.match(err, message);
    };
    fails([], /Usage: node src\/cli.ts/);
    fails(["weave", "x"], /no command called "weave"/);
    fails(["check"], /check needs a file/);
    fails(["check", "a", "b"], /takes one file, but was given 2/);
    fails(["check", "missing.heddle"], /cannot read missing.heddle: it does not exist/);
    fails(["check", "-", "--view", "cloth"], /check does not take --view/);
    fails(["check", "-", "--wat"], /--wat/);
    fails(["draw", "-", "--view", "side"], /--view is draft, cloth or back, not "side"/);
    fails(["draw", "-", "--ends", "0"], /--ends needs a number from 1 to 1000/);
    fails(["draw", "-", "--ends", "1001"], /--ends needs a number from 1 to 1000, not "1001"/);
    fails(["show", "-", "--first-pick", "left"], /--first-pick is top or bottom, not "left"/);
    fails(["draw", "-", "-o", join(folder, "no", "where.svg")], /cannot write/);
    fails(["import", "-"], /not a WIF file/);
    fails(["solve", "-"], /use # where the warp is on top/);
  });

  test("a reduction that saves nothing changes nothing", () => {
    const already = heddle(["treadles", "-"], TWILL);
    assert.match(already.err, /No change: 4 treadles is the fewest/);
    // Three feet do more than two: with at most two pressed, this one gets worse.
    const three = "threading: 1..4 tieup: 1..4 treadling: 1 1+2 1+2+3 1+3 2 2+3 2+3+4 3 3+4 4 1+4 2+4 1+2+4 1+3+4";
    const { err, out } = heddle(["treadles", "-"], three);
    assert.match(err, /No change: this has 4 treadles now, and pressing at most two at a time would take 6/);
    assert.match(out, /tieup: +1\.\.4\n/);
  });

  test("a full disk is explained", { skip: !existsSync("/dev/full") }, () => {
    const full = openSync("/dev/full", "w");
    const { status, stderr } = spawnSync(process.execPath, [CLI, "steps", join(folder, "twill.heddle")], { stdio: ["ignore", full, "pipe"], encoding: "utf8" });
    closeSync(full);
    assert.equal(status, 2);
    assert.match(stderr, /^heddle: cannot write the answer: .*ENOSPC.*\n$/);
  });

  test("a grid that needs too many shafts is refused, not written out", () => {
    // Each end is up on its own pick, so each needs its own shaft.
    const size = 1100;
    const grid = Array.from({ length: size }, (_, p) => ".".repeat(p) + "#" + ".".repeat(size - p - 1)).join("\n");
    const { status, out, err } = heddle(["solve", "-"], grid);
    assert.deepEqual([status, out], [2, ""]);
    assert.match(err, /needs 1,100 shafts, and the most is 1,024/);
  });

  test("says when only part of a cloth is drawn, and points a WIF file to the right command", () => {
    assert.match(heddle(["show", "-"], `${TWILL} ends 240`).err, /Showing 120 of 240 ends\. /);
    assert.match(heddle(["draw", "-", "--view", "cloth"], `${TWILL} ends 240 picks 300`).err, /Showing 120 of 240 ends and 120 of 300 picks\. /);
    assert.equal(heddle(["draw", "-", "--picks", "100"], `${TWILL} ends 40`).err, "");
    assert.equal(heddle(["show", "-"], TWILL).err, "");
    assert.match(heddle(["check", "-"], "[WIF]\nVersion=1.1").err, /is a WIF file; turn it into Heddle source first/);
  });

  test("a flood of mistakes is cut short", () => {
    const { err } = heddle(["check", "-"], "a:\n".repeat(500));
    assert.equal(err.match(/^error:/gm)!.length, 20);
    assert.match(err, /and 480 more/);
  });

  test("the cloth and its back can be shown here too", () => {
    assert.match(heddle(["show", "-", "--view", "cloth"], TWILL).out, /▀/);
    assert.notEqual(heddle(["show", "-", "--view", "back"], TWILL).out, heddle(["show", "-", "--view", "cloth"], TWILL).out);
  });

  test("help and version", () => {
    assert.match(heddle(["--help"]).out, /^Heddle: a small language/);
    assert.equal(heddle(["--help"]).status, 0);
    assert.match(heddle(["-v"]).out, /^\d+\.\d+\.\d+\n$/);
  });
});
