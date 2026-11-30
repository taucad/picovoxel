---
picovoxel: minor
---

In-call cancellation: the new `picovoxel/interrupt` subpath stops a running offset, voxelize or mesh call from another thread. `createInterrupt(pico)` returns `{ words, shared, begin(), cancel() }`: `begin()` opens an epoch that the native calls started after it capture, and `cancel(epoch)`, or `cancelInterrupt(words, epoch)` on any thread that received `words`, stops the calls of that epoch at their next check. A stopped call throws `PicoError` with the new code `PICO_INTERRUPTED`, keeps nothing it produced and leaves its operands unchanged; a cancel aimed at an earlier epoch never stops a later call. In-call stops need `picovoxel/multi` with shared memory (`shared` is true); on the serial build a cancel lands between calls.

A call that is never cancelled returns the same bytes as before.

New raw export: `Library_pnInterruptWords`, the address of the two epoch words. PicoGKRuntime patch 0010 and openvdb patch 0003 add the interrupter and its polls.
