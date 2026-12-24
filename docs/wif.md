# WIF files

WIF 1.1 is the format that weaving programs use to share drafts. `heddle wif`
writes one, `heddle import` turns one into Heddle source, and the playground does both.

## What has been checked

No commercial weaving program has opened a file from Heddle yet. This is what
stands behind the reader and the writer instead.

**Reading.** Heddle read the 51 sample files of
[dtx_to_wif](https://github.com/r-owen/dtx_to_wif_converter). Fifteen of them name
TempoWeave Studio, ProWeave or Mac WeaveIt as the program that wrote them. The rest
appear to be the converter's own output, or copies of it that were changed or damaged
to test it. A separate small reader, built on Python's own settings-file parser, read
them too.

- In the 48 files that hold a complete draft, the two agree on every crossing.
- The other three are damaged on purpose and say nothing about lifting. Heddle
  refuses them and says why.
- Some files name colours that they do not define. For those threads Heddle uses the
  file's default colour, or its own usual one if there is none, and says so.

**Writing.** The same separate reader found the right cloth and the right colours in
the exports of all 18 gallery cloths and 363 random drafts.

**PyWeaving.** Its reader was followed step by step, not run.
[PyWeaving](https://github.com/storborg/pyweaving) should open every gallery cloth.
Where it differs from the published format, Heddle keeps to the format:

- It refuses a lift plan unless the file claims to have no treadles. The format
  asks for at least one.
- It takes `0`, which stands for no shaft or no treadle, for the last one. So a pick
  that lifts nothing comes out wrong there.
- It refuses an end that is threaded on more than one shaft. The format allows that.
- It insists on units for the threads. The format makes them optional, so Heddle
  writes them.

## What a WIF file leaves out

- **Repeats.** The file lists every thread of the cloth. Heddle finds the repeat
  again when it reads one.
- **Names, functions and blocks.** These become plain lists of numbers.
- **Checks,** such as `maxfloat` and `layers`.

Accents are read from Unicode files and from the older Windows character set, but not
from the one that old Macs used.

Heddle has no thread spacing, so it writes none. It ignores the spacing, the
thickness and the private sections of files from other programs.
