/**
 * Opens the built playground from the disk in a real browser and uses it the way
 * a person would. Needs Google Chrome, which GitHub's machines have.
 *
 * Set SCREENSHOTS to a folder to keep a picture of each view.
 */
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { after, before, beforeEach, describe, test } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
import { audit, layout } from "./audit.ts";

const PAGE = new URL("../../playground/heddle.html", import.meta.url).href;
const { SCREENSHOTS } = process.env;

describe("the playground", () => {
  let browser: Browser;
  let page: Page;
  let faults: string[] = [];

  before(async () => {
    if (SCREENSHOTS) mkdirSync(SCREENSHOTS, { recursive: true });
    browser = await chromium.launch({ channel: "chrome" });
  });
  after(() => browser.close());

  beforeEach(async () => {
    faults = [];
    page = await open({});
  });

  async function open(options: Parameters<Browser["newPage"]>[0]): Promise<Page> {
    const opened = await browser.newPage({ viewport: { width: 1360, height: 900 }, ...options });
    // Nothing here is slow, so a wait this long means that something is wrong.
    opened.setDefaultTimeout(5000);
    opened.on("pageerror", (error) => faults.push(String(error)));
    opened.on("console", (message) => message.type() === "error" && faults.push(message.text()));
    opened.on("request", (request) => /^(file|data|blob):/.test(request.url()) || faults.push(`asked for ${request.url()}`));
    await opened.goto(PAGE);
    return opened;
  }

  const verdict = (): Promise<string | null> => page.textContent("#verdict");
  const write = async (text: string): Promise<void> => {
    await page.fill("#source", text);
    // The page waits for a pause in the typing.
    await page.waitForTimeout(300);
  };
  const shoot = async (name: string, from = page): Promise<void> => {
    if (SCREENSHOTS) await from.screenshot({ path: `${SCREENSHOTS}/${name}.png`, fullPage: true });
  };
  const noFaults = (): void => assert.deepEqual(faults, []);

  test("opens from a file, showing a cloth, and asks for nothing from the network", async () => {
    assert.equal(await verdict(), "This cloth holds together");
    assert.match((await page.textContent("#picture svg title"))!, /Cloth of Rosepath, 48 ends by 48 picks/);
    await shoot("cloth");
    noFaults();
  });

  test("shows a mistake where it is, and keeps the last good cloth", async () => {
    await write("threading: 1..4\ntieup: twill(2/2)\ntreadling: 1..5\n");
    assert.equal(await verdict(), "One mistake to put right");
    assert.match((await page.textContent("#messages"))!, /line 3, column 12 Treadle 5 is not in the tie-up, which has 4/);
    assert.equal(await page.textContent("#highlight .t-error"), "1..5");
    // What was typed is shown as it was typed, not dressed up as the start of a sentence.
    await write("threading: 1..4\ntieup: twil(2/2)\ntreadling: 1..4");
    assert.match((await page.textContent("#messages"))!, /column 8 twil is not defined ?Did you mean twill\?/);
    assert.deepEqual(await page.locator("#messages code").allTextContents(), ["twil", "twill"]);
    await write("threading: 1..4\ntieup: twill(2/2)\ntreadling: 1..5\n");
    assert.ok(await page.isVisible("#stale"));
    assert.ok(await page.isVisible("#picture svg"));
    await shoot("mistake");
    await page.click("#messages button");
    const selected = await page.$eval("#source", (box: HTMLTextAreaElement) => box.value.slice(box.selectionStart, box.selectionEnd));
    assert.equal(selected, "1..5");
    noFaults();
  });

  test("the coloured text lies exactly under the typed text", async () => {
    const long = `note "${"a long note that has to wrap onto several lines ".repeat(6)}"\n`;
    await write(`${long}threading: 1..4 // four\ntieup: twill(2/2)\ntreadling: 1..4\nwarp: indigo\n${"\n".repeat(40)}// the end`);
    const sizes = await page.evaluate(() =>
      ["source", "highlight"].map((id) => {
        const box = document.getElementById(id)!;
        box.scrollTop = 1e6;
        return [box.clientWidth, box.scrollHeight, box.scrollTop];
      }),
    );
    assert.deepEqual(sizes[0], sizes[1]);
    const text = await page.$eval("#highlight", (box) => box.textContent);
    assert.equal(text, `${await page.inputValue("#source")}\n`);
    noFaults();
  });

  test("every example opens without a mistake, and undo brings the old text back", async () => {
    const before = await page.inputValue("#source");
    const names = await page.$$eval("#examples option", (options) => options.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
    assert.equal(names.length, 18);
    for (const name of names) {
      await page.selectOption("#examples", name);
      assert.doesNotMatch((await verdict())!, /mistake/, name);
    }
    await page.focus("#source");
    for (let i = 0; i < names.length; i++) await page.keyboard.press("Control+z");
    assert.equal(await page.inputValue("#source"), before);
    noFaults();
  });

  test("names the threads under the pointer", async () => {
    await page.selectOption("#extent", "24");
    const box = (await page.locator("#picture svg").boundingBox())!;
    const cell = Math.min(box.width, box.height) / 24;
    // End 1 is on the right and pick 1 at the bottom. In Rosepath end 1 goes over pick 1 and under pick 2.
    const right = box.x + box.width / 2 + cell * 12;
    await page.mouse.move(right - cell / 2, box.y + box.height - cell / 2);
    assert.equal(await page.textContent("#readout"), "End 1, on shaft 1, goes over pick 1.");
    await page.mouse.move(right - cell / 2, box.y + box.height - cell * 1.5);
    assert.equal(await page.textContent("#readout"), "End 1, on shaft 1, goes under pick 2.");
    assert.deepEqual(await page.locator("#picture svg").boundingBox(), box, "the picture stays put under the pointer");
    noFaults();
  });

  test("the whole picture and its caption fit in the window", async () => {
    for (const [width, height] of [[1360, 900], [1024, 700]] as const) {
      await page.setViewportSize({ width, height });
      for (const tab of ["cloth", "back", "draft"]) {
        await page.click(`[data-tab=${tab}]`);
        const box = (await page.locator("#readout").boundingBox())!;
        assert.ok(box.y + box.height <= height, `${tab} and its caption end at ${box.y + box.height} in a window ${height} high`);
      }
    }
    noFaults();
  });

  test("the other views", async () => {
    await page.selectOption("#examples", "overshot");
    await shoot("cloth-overshot");
    await page.click("[data-tab=back]");
    assert.match((await page.textContent("#picture svg title"))!, /^Back of the cloth/);
    await page.click("[data-tab=draft]");
    assert.match((await page.textContent("#picture svg title"))!, /^Draft of Overshot/);
    await shoot("draft");
    await page.click("[data-tab=steps]");
    assert.equal(await page.textContent("#steps h1"), "Overshot");
    assert.equal(await page.locator("#steps table").count(), 3);
    await shoot("steps");
    noFaults();
  });

  test("a cloth in layers can be shown with a colour for each", async () => {
    const strokes = (): Promise<string[]> =>
      page.$$eval("#picture svg path", (paths) => [...new Set(paths.map((path) => path.getAttribute("stroke")!))]);
    assert.ok(await page.isHidden("#layers"));
    await page.selectOption("#examples", "falls-apart");
    const plain = await strokes();
    await page.check("#layers");
    const isColoured = async (): Promise<boolean> => {
      const found = await strokes();
      return found.includes("#b8434a") && found.includes("#5b93c4");
    };
    assert.ok(await isColoured());
    assert.match((await page.textContent("#readout"))!, /from the top down: red, blue/);
    await shoot("layers");
    await page.click("[data-tab=draft]");
    assert.ok(await page.isHidden("#layers"));
    await page.click("[data-tab=back]");
    assert.ok(await isColoured());
    assert.match((await page.textContent("#readout"))!, /turned over.*red, blue/);
    await page.uncheck("#layers");
    await page.click("[data-tab=cloth]");
    assert.deepEqual(await strokes(), plain);
    // A cloth in one piece has nothing to tell apart.
    await page.check("#layers");
    await page.selectOption("#examples", "rosepath");
    assert.ok(await page.isHidden("#layers"));
    assert.ok(!(await isColoured()));
    noFaults();
  });

  test("the help holds the language reference, with nothing to download", async () => {
    await page.click("[data-tab=help]");
    assert.equal(await page.textContent("#help h1"), "The Heddle language");
    assert.ok((await page.locator("#help table").count()) >= 3);
    const headings = await page.locator("#help h2").allTextContents();
    assert.ok(headings.includes("Pictures") && headings.includes("Limits") && !headings.includes("Grammar"));
    await shoot("help");
    // Something to look at takes you to where it can be seen.
    await page.selectOption("#examples", "denim");
    assert.ok(await page.isVisible("#picture svg"));
    noFaults();
  });

  test("shows a cloth of a chosen size at that size", async () => {
    await write("threading: 1..4 tieup: twill(2/2) treadling: 1..4 ends 10 picks 6");
    assert.match((await page.textContent("#picture svg title"))!, /10 ends by 6 picks/);
    await write("threading: 1..4 tieup: twill(2/2) treadling: 1..4 ends 500 picks 500");
    assert.match((await page.textContent("#readout"))!, /This shows 48 of 500 ends and 48 of 500 picks/);
    noFaults();
  });

  test("the place at the loom belongs to one cloth, and survives a half-typed number", async () => {
    const cloth = (picks: number): string => `threading: 1..4 tieup: twill(2/2) treadling: 1..4 picks ${picks}`;
    await page.click("[data-tab=loom]");
    await write(cloth(300));
    for (let i = 0; i < 30; i++) await page.click("#pick-next");
    await write(cloth(4));
    assert.equal(await page.textContent("#pick-count"), "Pick 4 of 4");
    await write(cloth(400));
    assert.equal(await page.textContent("#pick-count"), "Pick 31 of 400");
    await page.click("[data-tab=cloth]");
    await page.selectOption("#examples", "tartan");
    await page.reload();
    await page.click("[data-tab=loom]");
    assert.equal(await page.textContent("#pick-count"), "Pick 1 of 188");
    // Going back in the browser is not going back a pick.
    await page.focus("#pick-next");
    await page.click("#pick-next");
    await page.keyboard.press("Control+ArrowRight");
    assert.equal(await page.textContent("#pick-count"), "Pick 2 of 188");
    noFaults();
  });

  test("an old picture is always marked as old", async () => {
    await write("threading: 1 2 oops");
    await page.click("[data-tab=paint]");
    assert.ok(await page.isHidden("#stale"));
    await page.click("[data-tab=cloth]");
    assert.ok(await page.isVisible("#stale"));
    // Starting again with a mistake on the page, there is no picture yet, but painting still works.
    await page.reload();
    assert.match((await verdict())!, /mistake/);
    await page.click("[data-tab=loom]");
    assert.match((await page.textContent("#pick-count"))!, /no working draft/);
    assert.ok(await page.isDisabled("#pick-next"));
    await page.click("[data-tab=paint]");
    assert.ok(await page.isDisabled("#paint-copy"));
    assert.ok(await page.isVisible("#canvas svg"));
    noFaults();
  });

  test("the examples can be flipped through with the keyboard", async () => {
    await page.focus("#examples");
    await page.selectOption("#examples", "damask");
    assert.equal(await page.evaluate(() => document.activeElement!.id), "examples");
    assert.equal(await page.inputValue("#examples"), "damask");
    await page.focus("#source");
    await page.keyboard.type("//");
    assert.equal(await page.inputValue("#examples"), "");
    noFaults();
  });

  test("weaving along keeps the place", async () => {
    await page.selectOption("#examples", "houndstooth");
    await page.click("[data-tab=loom]");
    assert.equal(await page.textContent("#pick-count"), "Pick 1, which is 1 of 8 in the repeat");
    assert.equal(await page.textContent("#pick-press"), "Press 1");
    assert.ok(await page.isDisabled("#pick-back"));
    // Having come with the pointer, the arrow keys weave at once.
    await page.keyboard.press("ArrowRight");
    assert.equal(await page.textContent("#pick-press"), "Press 2");
    await page.keyboard.press("ArrowLeft");
    const place = await page.locator("#pick-next").boundingBox();
    await page.click("#pick-next");
    await page.click("#pick-next");
    // A weaver presses this hundreds of times, so it must not move.
    assert.deepEqual(await page.locator("#pick-next").boundingBox(), place);
    assert.equal(await page.textContent("#pick-press"), "Press 3");
    assert.match((await page.textContent("#pick-lift"))!, /^Black weft\. This raises shafts 3 and 4\./);
    await shoot("loom");
    await page.reload();
    assert.equal(await page.textContent("#pick-count"), "Pick 3, which is 3 of 8 in the repeat");
    // With no length chosen, the weaving goes on into the next repeat.
    for (let i = 0; i < 6; i++) await page.click("#pick-next");
    assert.equal(await page.textContent("#pick-count"), "Pick 9, which is 1 of 8 in the repeat");
    assert.equal(await page.textContent("#pick-press"), "Press 1");
    await page.click("#pick-restart");
    assert.equal(await page.textContent("#pick-count"), "Pick 1, which is 1 of 8 in the repeat");
    noFaults();
  });

  test("painting a cloth gives its draft", async () => {
    await page.click("[data-tab=paint]");
    await page.fill("#paint-ends", "4");
    await page.keyboard.press("Tab");
    await page.fill("#paint-picks", "4");
    await page.keyboard.press("Tab");
    await page.click("#paint-clear");
    assert.match((await page.textContent("#paint-answer"))!, /^Fill some squares/);
    const box = (await page.locator("#canvas svg").boundingBox())!;
    const cell = box.width / 4;
    // Pick 1 is at the bottom.
    const at = (column: number, pick: number): [number, number] => [box.x + cell * (column + 0.5), box.y + cell * (3 - pick + 0.5)];
    // One stroke across two squares, then two more squares by keyboard and the rest by pointer.
    await page.mouse.move(...at(3, 0));
    await page.mouse.down();
    await page.mouse.move(...at(2, 0), { steps: 5 });
    await page.mouse.up();
    for (const [column, pick] of [[2, 1], [1, 1], [1, 2], [0, 2], [0, 3]] as const) await page.mouse.click(...at(column, pick));
    await page.focus("#canvas");
    // Up is up: one pick higher and back down again.
    await page.keyboard.press("ArrowDown");
    assert.match((await page.getAttribute("#canvas", "aria-label"))!, /pick 3:/);
    await page.keyboard.press("ArrowUp");
    assert.match((await page.getAttribute("#canvas", "aria-label"))!, /pick 4:/);
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Space");
    await shoot("paint");
    assert.equal(await page.textContent("#paint-answer"), "This needs 4 shafts and 4 treadles. The cloth holds together.");
    // The first square is in the bottom right corner.
    assert.match(await page.innerHTML("#canvas"), /d="M3 3h/);
    await page.click("#paint-use");
    assert.equal(await page.getAttribute("[data-tab=cloth]", "aria-selected"), "true");
    assert.match(await page.inputValue("#source"), /threading: 1\.\.4\ntieup: +1\+2 2\+3 3\+4 1\+4\ntreadling: 1\.\.4/);
    noFaults();
  });

  test("choosing an example shows its cloth, even from the painting", async () => {
    await page.click("[data-tab=paint]");
    await page.selectOption("#examples", "waffle");
    assert.match((await page.textContent("#picture svg title"))!, /Cloth of Waffle/);
    assert.ok(await page.isVisible("#picture svg"));
    noFaults();
  });

  test("on a phone the loom comes first, and changing tabs never loses the tabs", async () => {
    const phone = await open({ viewport: { width: 390, height: 844 } });
    const topOf = async (selector: string): Promise<number> => (await phone.locator(selector).boundingBox())!.y;
    await phone.locator(".tabs").scrollIntoViewIfNeeded();
    await phone.click("[data-tab=loom]");
    assert.ok((await topOf(".seeing")) < (await topOf(".writing")));
    await phone.evaluate(() => scrollTo(0, 0));
    assert.ok((await topOf("#pick-next")) + 48 < 844, "the next step can be reached without scrolling");
    await shoot("phone-loom", phone);
    // The text comes back above the tabs, which would push them out of sight if the page did not move along.
    await phone.click("[data-tab=cloth]");
    assert.ok((await topOf(".seeing")) > 0 && (await topOf("#picture")) < 700);
    noFaults();
  });

  test("a painting is not easily lost", async () => {
    await page.click("[data-tab=paint]");
    await page.click("#paint-copy");
    const painted = (): Promise<string> => page.innerHTML("#canvas");
    const before = await painted();
    await page.fill("#paint-ends", "");
    await page.focus("#paint-picks");
    assert.notEqual(await page.inputValue("#paint-ends"), "");
    assert.equal(await painted(), before);
    await page.click("#paint-clear");
    assert.notEqual(await painted(), before);
    await page.click("#paint-undo");
    assert.equal(await painted(), before);
    await page.reload();
    assert.equal(await painted(), before);
    // One quick stroke from corner to corner fills the whole diagonal.
    await page.click("#paint-clear");
    const box = (await page.locator("#canvas svg").boundingBox())!;
    await page.mouse.move(box.x + 4, box.y + 4);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width - 4, box.y + box.height - 4);
    await page.mouse.up();
    assert.match((await page.textContent("#paint-answer"))!, /This needs 8 shafts and 8 treadles\. The cloth holds together\./);
    noFaults();
  });

  test("saves a WIF file that opens again as the same cloth", async () => {
    await page.selectOption("#examples", "damask");
    // A WIF file says how large its cloth is, so compare one whole cloth and not a view that repeats it.
    await page.selectOption("#extent", "whole");
    const pictureOf = (): Promise<string> => page.innerHTML("#picture");
    const cloth = await pictureOf();
    const saving = page.waitForEvent("download");
    await page.selectOption("#save-as", "wif");
    await page.click("#save");
    const saved = await saving;
    assert.equal(saved.suggestedFilename(), "satin-damask.wif");
    const wif = readFileSync((await saved.path())!, "utf8");
    assert.match(wif, /^\[WIF\]/);
    await write("");
    await page.setInputFiles("#file", { name: "x.wif", mimeType: "text/plain", buffer: Buffer.from(wif) });
    await page.waitForFunction(() => document.querySelector("#verdict")!.textContent!.includes("holds together"));
    assert.equal(await pictureOf(), cloth);
    const unsure = wif.replace(/Rising Shed=.*\r\n/, "");
    await page.setInputFiles("#file", { name: "unsure.wif", mimeType: "text/plain", buffer: Buffer.from(unsure) });
    // The warning has to outlast the pause after which the page looks at the text again.
    await page.waitForTimeout(500);
    assert.match((await page.textContent("#messages"))!, /a rising shed is assumed/);
    await page.setInputFiles("#file", { name: "bad.wif", mimeType: "text/plain", buffer: Buffer.from("nonsense") });
    await page.waitForFunction(() => document.querySelector("#messages")!.textContent!.includes("bad.wif cannot be read"));
    noFaults();
  });

  for (const [device, width, height] of [["desktop", 1360, 900], ["small laptop", 1024, 700], ["phone", 390, 844], ["narrowest phone", 320, 640]] as const) {
    for (const colorScheme of ["light", "dark"] as const) {
      test(`is easy to read and use on a ${device}, ${colorScheme}`, async () => {
        const view = await open({ viewport: { width, height }, colorScheme });
        await view.selectOption("#examples", "overshot");
        const troubles: string[] = [];
        for (const tab of ["cloth", "back", "draft", "steps", "loom", "paint", "help"]) {
          await view.click(`[data-tab=${tab}]`);
          troubles.push(...(await audit(view)).map((trouble) => `${tab}: ${trouble}`));
          if (colorScheme === "light") console.log(`${device}, ${tab}\n${await layout(view)}\n`);
        }
        await view.fill("#source", "threading: 1..4 warp: indgo\ntieup: 1 +\ntreadling: 9");
        await view.waitForTimeout(300);
        troubles.push(...(await audit(view)).map((trouble) => `mistakes: ${trouble}`));
        assert.deepEqual(troubles, []);
      });
    }
  }

  test("fits a phone, and has a dark side", async () => {
    const phone = await open({ viewport: { width: 390, height: 844 }, colorScheme: "dark" });
    const overflow = await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0);
    await shoot("phone-dark", phone);
    await phone.click("[data-tab=paint]");
    assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    // Every tab can be seen, and each button is beside its list.
    assert.ok(await phone.$eval(".tabs", (tabs) => tabs.scrollWidth <= tabs.clientWidth));
    for (const [list, button] of [["#examples", "#open"], ["#save-as", "#save"]] as const) {
      const [a, b] = [(await phone.locator(list).boundingBox())!, (await phone.locator(button).boundingBox())!];
      assert.ok(Math.abs(a.y - b.y) < 2 && a.x + a.width < b.x, `${button} is beside ${list}`);
    }
    await shoot("phone-paint", phone);
    const dark = await open({ colorScheme: "dark" });
    await shoot("dark", dark);
    noFaults();
  });
});
