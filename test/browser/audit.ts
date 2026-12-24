import type { Page } from "playwright-core";

/**
 * Looks over what is on the page now, and lists anything a person would have
 * trouble with: faint text, cut-off or overlapping things, small targets, and
 * controls with no name.
 */
export function audit(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const troubles: string[] = [];
    const nameOf = (el: Element): string =>
      `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""} "${(el.textContent ?? "").trim().slice(0, 30)}"`;
    const isShown = (el: Element): boolean =>
      el.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().width > 0;

    // Let the browser turn any way of writing a colour into red, green, blue and opacity.
    const pen = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const channels = (colour: string): number[] => {
      pen.clearRect(0, 0, 1, 1);
      pen.fillStyle = colour;
      pen.fillRect(0, 0, 1, 1);
      return [...pen.getImageData(0, 0, 1, 1).data];
    };
    const luminance = (rgb: number[]): number => {
      const [r, g, b] = rgb.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const backgroundOf = (el: Element | null): number[] => {
      for (let at = el; at; at = at.parentElement) {
        const found = channels(getComputedStyle(at).backgroundColor);
        if (found[3] === 255) return found.slice(0, 3);
      }
      return channels(getComputedStyle(document.documentElement).colorScheme.includes("dark") ? "#121212" : "#fff").slice(0, 3);
    };

    const page = document.documentElement;
    if (page.scrollWidth > page.clientWidth) troubles.push(`the page is ${page.scrollWidth - page.clientWidth}px wider than the window`);

    for (const el of document.querySelectorAll("body *")) {
      const ownText = [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent!.trim() !== "");
      if (!isShown(el) || el.closest("svg, script, option") || !ownText) continue;
      const style = getComputedStyle(el);
      const isDisabled = el instanceof HTMLButtonElement && el.disabled;
      const text = channels(style.color);
      if (text[3] !== 0 && !isDisabled) {
        const [a, b] = [luminance(text.slice(0, 3)), luminance(backgroundOf(el))];
        const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        if (contrast < 4.5) troubles.push(`${nameOf(el)} is faint: contrast ${contrast.toFixed(1)}`);
      }
      if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && style.display !== "inline") {
        troubles.push(`${nameOf(el)} is cut off by ${el.scrollWidth - el.clientWidth}px`);
      }
    }

    const controls = [...document.querySelectorAll("button, select, input, textarea")].filter(isShown);
    for (const el of controls) {
      const { height, left, right } = el.getBoundingClientRect();
      const labelled = (el as HTMLInputElement).labels?.length || el.getAttribute("aria-label") || el.textContent!.trim();
      if (!labelled) troubles.push(`${nameOf(el)} has no name`);
      const isPlainText = el.closest("#messages") || (el instanceof HTMLInputElement && el.type === "checkbox");
      if (height < 36 && !isPlainText) troubles.push(`${nameOf(el)} is only ${height}px high`);
      const scrolls = el.closest(".tabs");
      if (!scrolls && (left < 0 || right > document.documentElement.clientWidth + 1)) troubles.push(`${nameOf(el)} is off the page`);
    }
    for (const [i, a] of controls.entries()) {
      for (const b of controls.slice(i + 1)) {
        const [p, q] = [a.getBoundingClientRect(), b.getBoundingClientRect()];
        const overlaps = p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1;
        if (overlaps) troubles.push(`${nameOf(a)} overlaps ${nameOf(b)}`);
      }
    }
    return troubles;
  });
}

/** Where the main parts of the page are, for reading in a log when there is no picture to look at. */
export function layout(page: Page): Promise<string> {
  return page.evaluate(() => {
    const parts = ["#selvedge", "header", "h1", "header p", ".actions", ".editor", "#verdict", "#messages", "#facts", ".tabs", ".bar", "#picture", "#picture svg", "#steps", "#pick-press", "#pick-picture svg", "#canvas svg", "#paint-preview svg", "#paint-answer", "#paint-use", "footer"];
    return parts
      .flatMap((selector) => {
        const el = [...document.querySelectorAll(selector)].find((e) => e.checkVisibility());
        if (!el) return [];
        const { left, top, width, height } = el.getBoundingClientRect();
        return [`${selector.padEnd(20)} ${[left, top + scrollY, width, height].map((n) => String(Math.round(n)).padStart(5)).join("")}`];
      })
      .join("\n");
  });
}
