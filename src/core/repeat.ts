/**
 * The smallest number of steps after which a list starts again from the
 * beginning, even if it stops partway through a repeat.
 *
 * This is the failure function of Knuth, Morris and Pratt, which looks at each
 * item only a few times however long the list is.
 */
export function leadingRepeat(items: readonly unknown[]): number {
  const matched = [0];
  for (let i = 1; i < items.length; i++) {
    let length = matched[i - 1]!;
    while (length > 0 && items[i] !== items[length]) length = matched[length - 1]!;
    matched.push(items[i] === items[length] ? length + 1 : 0);
  }
  return items.length - matched.at(-1)!;
}

/** The smallest group that makes up the whole list by repeating a whole number of times. */
export function wholeRepeat(items: readonly unknown[]): number {
  const group = leadingRepeat(items);
  return items.length % group === 0 ? group : items.length;
}
