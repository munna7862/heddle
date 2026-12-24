import type { Draft, Layer } from "../../src/index.ts";

/** Colours that stay apart from one another, for the layers from the top one down. */
export const LAYER_COLOURS = ["#b8434a", "#4f86b5", "#d9a83c", "#5d8a58"];

/** The same cloth with every thread in the colour of its layer, so that layers lying on each other can be told apart. */
export function colourLayers(draft: Draft, layers: readonly Layer[]): Draft {
  const warp: string[] = [];
  const weft: string[] = [];
  for (const [i, { ends, picks }] of layers.entries()) {
    const colour = LAYER_COLOURS[i % LAYER_COLOURS.length]!;
    for (const end of ends) warp[end - 1] = colour;
    for (const pick of picks) weft[pick - 1] = colour;
  }
  return { ...draft, warp, weft };
}
