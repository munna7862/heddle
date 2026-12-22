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
    // End 1 is on the right. In Rosepath it goes over pick 1 and under pick 2.
    const right = box.x + box.width / 2 + cell * 12;
    await page.mouse.move(right - cell / 2, box.y + cell / 2);
    assert.equal(await page.textContent("#readout"), "End 1, on shaft 1, goes over pick 1.");
    await page.mouse.move(right - cell / 2, box.y + cell * 1.5);
    assert.equal(await page.textContent("#readout"), "End 1, on shaft 1, goes under pick 2.");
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

  test("weaving along keeps the place", async () => {
    await page.selectOption("#examples", "houndstooth");
    await page.click("[data-tab=loom]");
    assert.equal(await page.textContent("#pick-count"), "Pick 1 of 8");
    assert.equal(await page.textContent("#pick-press"), "Press 1");
    const place = await page.locator("#pick-next").boundingBox();
    await page.click("#pick-next");
    await page.click("#pick-next");
    // A weaver presses this hundreds of times, so it must not move.
    assert.deepEqual(await page.locator("#pick-next").boundingBox(), place);
    assert.equal(await page.textContent("#pick-press"), "Press 3");
    assert.match((await page.textContent("#pick-lift"))!, /black weft\. This raises shafts 3, 4\./);
    await shoot("loom");
    await page.reload();
    assert.equal(await page.textContent("#pick-count"), "Pick 3 of 8");
    await page.click("#pick-restart");
    assert.equal(await page.textContent("#pick-count"), "Pick 1 of 8");
    noFaults();
  });

  test("painting a cloth gives its draft", async () => {
    await page.click("[data-tab=paint]");
    await page.fill("#paint-ends", "4");
    await page.keyboard.press("Tab");
    await page.fill("#paint-picks", "4");
    await page.keyboard.press("Tab");
    await page.click("#paint-clear");
    assert.match((await page.textContent("#paint-answer"))!, /1 shaft and 1 treadle\. But ends 1, 2, 3 and 4 are never caught/);
    const box = (await page.locator("#canvas svg").boundingBox())!;
    const cell = box.width / 4;
    const at = (column: number, row: number): [number, number] => [box.x + cell * (column + 0.5), box.y + cell * (row + 0.5)];
    // One stroke across two squares, then two more squares by keyboard and the rest by pointer.
    await page.mouse.move(...at(3, 0));
    await page.mouse.down();
    await page.mouse.move(...at(2, 0), { steps: 5 });
    await page.mouse.up();
    for (const [column, row] of [[2, 1], [1, 1], [1, 2], [0, 2], [0, 3]] as const) await page.mouse.click(...at(column, row));
    await page.focus("#canvas");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Space");
    await shoot("paint");
    assert.equal(await page.textContent("#paint-answer"), "This needs 4 shafts and 4 treadles. The cloth holds together.");
    await page.click("#paint-use");
    assert.match(await page.inputValue("#source"), /threading: 1\.\.4\ntieup: +1\+2 2\+3 3\+4 1\+4\ntreadling: 1\.\.4/);
    noFaults();
  });

  test("saves a WIF file that opens again as the same cloth", async () => {
    await page.selectOption("#examples", "damask");
    const pictureOf = (): Promise<string> => page.innerHTML("#picture");
    const cloth = await pictureOf();
    const saving = page.waitForEvent("download");
    await page.selectOption("#save", "wif");
    const saved = await saving;
    assert.equal(saved.suggestedFilename(), "satin-damask.wif");
    const wif = readFileSync((await saved.path())!, "utf8");
    assert.match(wif, /^\[WIF\]/);
    await write("");
    await page.setInputFiles("#file", { name: "x.wif", mimeType: "text/plain", buffer: Buffer.from(wif) });
    await page.waitForFunction(() => document.querySelector("#verdict")!.textContent!.includes("holds together"));
    assert.equal(await pictureOf(), cloth);
    await page.setInputFiles("#file", { name: "bad.wif", mimeType: "text/plain", buffer: Buffer.from("nonsense") });
    await page.waitForFunction(() => document.querySelector("#messages")!.textContent!.includes("cannot be read"));
    noFaults();
  });

  for (const [device, width, height] of [["desktop", 1360, 900], ["small laptop", 1024, 700], ["phone", 390, 844]] as const) {
    for (const colorScheme of ["light", "dark"] as const) {
      test(`is easy to read and use on a ${device}, ${colorScheme}`, async () => {
        const view = await open({ viewport: { width, height }, colorScheme });
        await view.selectOption("#examples", "overshot");
        const troubles: string[] = [];
        for (const tab of ["cloth", "back", "draft", "steps", "loom", "paint"]) {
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
    assert.equal(overflow, 0);
    await shoot("phone-dark", phone);
    await phone.click("[data-tab=paint]");
    assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
    await shoot("phone-paint", phone);
    const dark = await open({ colorScheme: "dark" });
    await shoot("dark", dark);
    noFaults();
  });
});
