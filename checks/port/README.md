# The old library's behaviours

What users of the library before this one could rely on, written once and run on both. `harness.ts` has what a test gets,
`driver.ts` the words in which it speaks, and `old.ts` and `new.ts` say them to each library.

```sh
bun checks/port/run.ts                  # all, on this library
bun checks/port/run.ts input frames     # those whose id has one of these words
bun checks/port/run.ts --old            # on the library before, built, at `PORT_OLD` or in ../port-old
bun checks/port/run.ts --list           # what there is, and why some of it isn't tested
bun checks/port/break.ts input          # switches features of the old library off, to see that tests can fail
node --conditions=bun checks/port/run.ts   # this library on Node, where some things differ
bun checks/port/run.ts --out r.json --go-on   # keeps each result at once, and goes on where it was cut off
```

`CHROMIUM_PATH` names the Chrome. The headless shell and an installed Chrome differ, so run both. `AT_ONCE`, or `PORT_CHROMES`,
says how many run at once on the computer, 4 unless given. The old library is built with
`vp pack --no-dts --no-sourcemap` in its `packages/browser` and `packages/chromium`. One test in `groups/pictures.ts` needs `cc` and
Linux.
