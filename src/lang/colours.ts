import type { Colour } from "../core/draft.ts";

/** Yarn colours that need no definition. A draft can still define its own under the same name. */
export const YARN_COLOURS: ReadonlyMap<string, Colour> = new Map(
  Object.entries({
    white: "#ffffff",
    cream: "#f3ead7",
    linen: "#ddcfb0",
    silver: "#c3c7cb",
    grey: "#868b91",
    charcoal: "#3b3f45",
    black: "#17181a",
    gold: "#dba52c",
    ochre: "#bd7f22",
    orange: "#db6d28",
    rust: "#a4472c",
    red: "#bf2f33",
    madder: "#8f2d32",
    rose: "#d68a96",
    plum: "#6b2f52",
    violet: "#6a4f9a",
    indigo: "#2f3e75",
    navy: "#1d2747",
    blue: "#2f66ab",
    sky: "#8fb6d6",
    teal: "#1f6f73",
    green: "#3f7d44",
    moss: "#7a8b41",
    olive: "#5b5d2c",
    brown: "#6b4a33",
  }),
);
