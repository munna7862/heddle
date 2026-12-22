/** Words that weavers use for something this language calls by another name. */
export const OTHER_WORDS: ReadonlyMap<string, string> = new Map(
  Object.entries({
    harness: "shafts",
    harnesses: "shafts",
    frames: "shafts",
    pedals: "treadles",
    pedalling: "treadling",
    "tie-up": "tieup",
    "tie-ups": "tieup",
    peg: "liftplan",
    pegplan: "liftplan",
    "lift-plan": "liftplan",
    width: "ends",
    length: "picks",
    title: "draft",
    name: "draft",
    colors: "color",
    colours: "colour",
  }),
);

/** The candidate closest to a misspelt word, if one is close enough to be what was meant. */
export function closest(word: string, candidates: Iterable<string>): string | undefined {
  const allowed = word.length <= 3 ? 1 : 2;
  const LONGEST = 40;
  if (word.length > LONGEST) return undefined;
  let best: string | undefined;
  let bestDistance = allowed + 1;
  for (const candidate of candidates) {
    if (Math.abs(candidate.length - word.length) > allowed) continue;
    const distance = editDistance(word.toLowerCase(), candidate.toLowerCase());
    const isCloser = distance < bestDistance || (distance === bestDistance && sharedStart(word, candidate) > sharedStart(word, best));
    if (isCloser) {
      best = candidate;
      bestDistance = distance;
    }
  }
  return best;
}

/** How many letters two words have in common from the start. */
function sharedStart(a: string, b = ""): number {
  let length = 0;
  while (length < a.length && a[length] === b[length]) length++;
  return length;
}

/** Letters to add, drop, change, or swap with a neighbour to turn one word into the other. */
export function editDistance(a: string, b: string): number {
  let beforeLast: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      let cost = Math.min(last[j]! + 1, row[j - 1]! + 1, last[j - 1]! + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        cost = Math.min(cost, beforeLast[j - 2]! + 1);
      }
      row.push(cost);
    }
    beforeLast = last;
    last = row;
  }
  return last[b.length]!;
}
