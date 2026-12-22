# Decisions

Why things are the way they are. Newest last.

**1. The language has no loops, conditions or arithmetic.** Every value is a
finite sequence, and names must be defined before they are used, even inside a
function, so every program ends and nothing can recurse. Weaving needs repeats, reflections and
block substitution, and those are built in. A general-purpose language would
express more and guarantee less.

**2. Sequences are written with spaces, not commas.** Weavers already write
threadings as `1 2 3 4`. Commas are kept for separating the values given to a
function.

**3. `+` means together.** `1+3` is two treadles pressed at once, or two shafts
tied to one treadle. It is what weavers write. This is why there is no addition:
one symbol with two meanings would be a trap.

**4. Line breaks mean nothing.** A long threading can be wrapped anywhere.
Statements start with a reserved word, so the parser always knows where the next
one begins, and one mistake does not hide the ones after it.

**5. Every value remembers where it was written.** A shaft number that came
through two functions and a repeat still points back to where it was written. A number that was
worked out, by `+` or `twill` for example, points to the expression that made it.
Errors in a 400-thread draft are useless otherwise.

**6. Expansion is limited.** `((1*1000)*1000)*1000` is a few characters of source and
a billion threads. A size is checked before the sequence is built, and the work done
in all is counted, so that a short file cannot do it a little at a time.

**7. A draft is a repeat unless it says otherwise.** Checks treat the threading
and treadling as tiling the cloth. If `ends` or `picks` asks for less than two
repeats, the checks look at exactly that cloth, because a float cannot run on into
a repeat that is not there.

**8. Layers come from a graph, not from row sums.** The published row-sum test is
shorter but only answers yes or no. See `design.md`.

**9. No runtime dependencies.** The whole tool is a few thousand lines and has to
run from a local file with no network. Development uses four packages: TypeScript
to check types, its Node type definitions, esbuild to bundle the playground, and
playwright-core to test it in a browser.

**10. Source runs without a build.** Node 22.18 and later strips types itself, so
`node src/cli.ts` works straight after a clone, with nothing to install. The
compiler option `erasableSyntaxOnly` keeps it that way.

**11. Drafts start at the top right, and cloth at the bottom right.** Most American
drafts are printed with the tie-up in the top right corner and read from there. The
cloth itself grows upwards from the weaver, so its picture does too. That makes the
two mirror images, which is awkward but true, and it means that the picture of the
cloth matches the loom. Either can be flipped.

**12. The licence is MIT.** It is short, widely understood, and lets a weaver or a
company use the tool without asking.

**13. Comments start with `//`, not `#`.** `#` already starts a colour, and `#add`
or `#bad` is both a valid colour and a plausible comment.

**14. `treadles` stops at two feet.** Pressing three treadles at once is possible on
some looms, and could save more, but it is hard to do with two feet. The command says
that this is the rule it follows.

**15. `check` does not warn about float length unless asked.** Three is long in fine
linen and seven is normal in overshot. The longest float is always reported, and
`maxfloat` turns a preference into a check.
