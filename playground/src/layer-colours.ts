import type { Draft, Layer } from "../../src/index.ts";

/** Colours for the cloths from the top one down. They differ in lightness too, for eyes that do not tell red from green. */
export const CLOTH_COLOURS = [
  { name: "red", colour: "#b8434a" },
  { name: "blue", colour: "#5b93c4" },
  { name: "black", colour: "#30333c" },
  { name: "white", colour: "#f1efe9" },
] as const;

/** For threads that nothing catches. No cloth has this colour. */
export const LOOSE_COLOUR = { name: "yellow", colour: "#efbf2e" } as const;

/** A thread on its own is no cloth. */
const isCloth = ({ ends, picks }: Layer): boolean => ends.length > 0 && picks.length > 0;

/** The same draft with every thread in the colour of the cloth it belongs to, so that cloths lying on each other can be told apart. */
export function colourLayers(draft: Draft, layers: readonly Layer[]): Draft {
  const warp: string[] = [];
  const weft: string[] = [];
  let cloths = 0;
  for (const layer of layers) {
    const { colour } = isCloth(layer) ? CLOTH_COLOURS[cloths++ % CLOTH_COLOURS.length]! : LOOSE_COLOUR;
    for (const end of layer.ends) warp[end - 1] = colour;
    for (const pick of layer.picks) weft[pick - 1] = colour;
  }
  return { ...draft, warp, weft };
}

/** Says what the colours mean. */
export function describeColours(layers: readonly Layer[]): string {
  const cloths = layers.filter(isCloth).length;
  const names = Array.from({ length: cloths }, (_, i) => CLOTH_COLOURS[i % CLOTH_COLOURS.length]!.name);
  const said: string[] = [];
  if (cloths === 1) said.push(`The cloth is ${names[0]}.`);
  if (cloths > 1) {
    said.push(`Separate cloths, from the top down: ${names.join(", ")}. Neighbours are never woven into each other, though a shuttle that weaves both joins them at the edge.`);
  }
  if (cloths < layers.length) said.push(`Nothing catches the threads in ${LOOSE_COLOUR.name}.`);
  return said.join(" ");
}
