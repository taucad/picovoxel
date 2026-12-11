# Changelog

Release entries are generated from Nx Version Plans. The first release is 0.1.0.

## 0.4.1 (2026-12-11)

### 🩹 Fixes

- The package homepage is now https://picovoxel.xyz. ([#61](https://github.com/taucad/picovoxel/pull/61))

### ❤️ Thank You

- Richard Fontein @rifont

## 0.4.0 (2026-11-30)

### 🚀 Features

- In-call cancellation: the new `picovoxel/interrupt` subpath stops a running offset, voxelize or mesh call from another thread. ([#58](https://github.com/taucad/picovoxel/pull/58))

  `createInterrupt(pico)` returns `{ words, shared, begin(), cancel() }`. `begin()` opens an epoch that later native calls capture. `cancel(epoch)`, or `cancelInterrupt(words, epoch)` on any thread that received `words`, stops that epoch's calls at their next check.

  A stopped call throws `PicoError` with the new code `PICO_INTERRUPTED`, keeps nothing it produced and leaves its operands unchanged. A cancel aimed at an earlier epoch never stops a later call.

  In-call stops need `picovoxel/multi` with shared memory (`shared` is true); on the serial build a cancel lands between calls.

  A call that is never cancelled returns the same bytes as before.

  New raw export: `Library_pnInterruptWords`, the address of the two epoch words. PicoGKRuntime patch 0010 and openvdb patch 0003 add the interrupter and its polls.

### 🩹 Fixes

- `picovoxel/interrupt` now moves the cancel word forward only. A late cancel of an older epoch no longer replaces a newer one, and `begin()` drops a cancel left from before the epoch counter wrapped. `shared` no longer reads the `SharedArrayBuffer` global. ([#59](https://github.com/taucad/picovoxel/pull/59))

### ❤️ Thank You

- Richard Fontein @rifont

## 0.3.0 (2026-11-17)

### 🚀 Features

- The tape evaluator takes six new opcodes for tapes lifted from compiled .NET code: `F32` (20) rounds a value to float, `LT`, `LE` and `EQ` (21 to 23) compare two values, and `SELECT` (24) picks one of the two operands its `PAIR` (25) names. They run in the scalar, SIMD and interval evaluators alike. The expression compiler never emits them, so the tapes it builds, and their output bytes, are unchanged. ([#47](https://github.com/taucad/picovoxel/pull/47))

  New raw exports: `Voxels_RenderImplicitTapeChecked` and `Voxels_IntersectImplicitTapeChecked` fill as their unchecked forms do but return 1, leaving the target unchanged, if any sample is not finite; `Tape_EvaluatePoints` evaluates a tape at a list of points.

- Grid paging: Voxels grids are paged by default. When a runtime's resident grids exceed the pager's budget (2 GiB by default, the headroom of the 4 GiB heap), the least recently used are parked, compressed with LZ4, outside the wasm heap, and restored on their next use. Output bytes are unchanged with paging on or off, and below the budget nothing is parked. `createPico({ pager })` and `createPicoRuntime({ pager })` take `budgetBytes`, `codec`, `mode` (`'serial'`, `'pooled'` or `'pipelined'`), `arena`, `store` (`'ram'` or a `'disk'` scratch file) and `storeMaxBytes`; `pager: false` turns it off. Paging out of heap or store space is `PICO_OUT_OF_MEMORY`. ([#56](https://github.com/taucad/picovoxel/pull/56))

  `pico.footprint` reports the heap and the far store side by side (`heapBytes`, `farBytes`) with the pager's counters, for hosts that recycle workers by memory. A `Metadata` view held across a park throws `PICO_DISPOSED`; `voxels.metadata` hands out a fresh one.

  A failed call's own error now always reaches the caller: cleanup after a failure no longer replaces it.

  New raw exports: `K7_nPark`, `K7_hRestore`, `K7_nArena`, `K7_nRearm` and `K7_nLastError`, the park TU behind the pager. LZ4 is a new bundled dependency (BSD-2-Clause, see NOTICE).

- Streamed export: `voxels.streamStl(write)` meshes a grid in batches of 128³-voxel nodes and hands each batch's binary STL records to `write`, so neither the mesh nor the file is ever held whole; the chunks are the bytes `toMesh().toStl()` returns. `voxels.streamMesh(onChunk)` streams the same mesh as indexed batches, and `mesh.streamStl(write)` streams an existing mesh. `{ includeHeader: true }` makes the chunks a complete file in order, for append-only sinks. ([#55](https://github.com/taucad/picovoxel/pull/55))

  Intermediates can be freed as a build goes: the boolean and offset families take `{ consume: true }`, which disposes the receiver as part of the call (an offset then reuses its grid instead of copying it), and `pico.scope(build)` disposes everything `build` created except what it returns. Disposing is now documented as required for large work inside one task, and the HelixHeatX example frees every intermediate at its last use.

  `toStl()`, `mesh.vertices` and `mesh.triangles` no longer stage a copy of the mesh in the heap, and `voxels.gridHash()` no longer copies the grid. Output bytes are unchanged.

  New raw exports: `Mesh_pVertexData`, `Mesh_pTriangleData`, `Mesh_GetStlRecords`, the `MeshStream_*` slab mesher, and `Voxels_GetGridHashCopy`, the copy-based grid hash kept as the streamed hash's oracle.

### ❤️ Thank You

- Richard Fontein @rifont

## 0.2.1 (2026-10-26)

### 🩹 Fixes

- Build with Emscripten 6.0.2, restore the wasmBinary and mainScriptUrlOrBlob overrides, and preserve runningWorkers as a live compatibility getter. Retain fixed-length memory buffers for browser TextDecoder compatibility. ([9204819](https://github.com/taucad/picovoxel/commit/9204819))

### ❤️ Thank You

- Richard Fontein @rifont

## 0.2.0 (2026-10-25)

### 🚀 Features

- `voxels.toMesh({ adaptivity, relax })` meshes adaptively through OpenVDB: `adaptivity` in [0, 1) merges near-coplanar cells into fewer triangles, `relax` runs OpenVDB's relax pass on them, and both default off, so `toMesh()` writes the same bytes as before. An adaptive mesh is `fast`, and an exact-lane session refuses it. ([#33](https://github.com/taucad/picovoxel/pull/33))

  The offset family (`offset`, `doubleOffset`, `smoothen`, `fillet`, `shell`) takes an opt-in `fastSweeping: true`, a fast-sweeping offset engine whose result is `fast`; a fillet through it keeps every beam of the lattice it closes. `raycastBatch({ subVoxel: true })` returns hits at their fractional position instead of truncated to whole voxels.

  Faster with the same output: the tape fills hoist y-only and z-only work out of the voxel loop and square with `a*a`; `maskedByImplicit` evaluates only where the mask stores something; `properties()` measures once; contour stitching is linear; millimetre STL export skips the float32 transform chain; the adaptive merge in OpenVDB takes an exact fast path.

  Fixes: the multi-threaded entry refreshes its heap views after a worker grows memory; `mesh.vertices` and `mesh.triangles` return copies, so editing them no longer changes later exports; an empty mesh exports as a valid GLB; out-of-range mesh indices throw instead of storing a dangling index; a scalar field built from voxels holds only the requested value; a zero-length flat-capped lattice beam renders nothing instead of NaN. A native allocation that fails at the 4 GiB heap limit throws `PICO_OUT_OF_MEMORY` instead of `PICO_INVALID_HANDLE`.

### ❤️ Thank You

- Richard Fontein @rifont

## 0.1.0 (2026-09-28)

### 🚀 Features

- First release: the PicoGK voxel and implicit geometry kernel on OpenVDB, compiled to WebAssembly with Emscripten 5.0.1 behind a typed TypeScript API. `picovoxel` is the serial build and `picovoxel/multi` the pthreads build of the same API. ([#8](https://github.com/taucad/picovoxel/pull/8))

  The other entries are `picovoxel/latticelibrary`, `picovoxel/numerics`, `picovoxel/raw`, `picovoxel/shapekernel`, `picovoxel/slicing` and `picovoxel/three`. Both wasm modules are built in CI from pinned sources, and the relocatable assets ship on their own subpaths (`picovoxel/wasm`, `picovoxel/glue`, `picovoxel/multi/wasm`, `picovoxel/multi/worker`) for hosts that supply `locateFile`, `mainScriptUrlOrBlob` or `instantiateWasm`. The package is ESM-only, and `require()` fails with an ESM-only diagnostic. It needs Node 22.14.0 or later, and the multi entry needs cross-origin isolation in browsers.

  Every session has a lane. An `exact` session reproduces the reference results byte for byte, a `fast` session allows faster algorithms that change values slightly, and exports stamp or refuse fast-lane geometry as `docs/lanes.md` describes. Both builds are wasm32 with a 4 GiB heap. `compatibility.md` lists the supported hosts, each with its CI job, and the known issues.

- `Mesh.measure()` returns a mesh's enclosed volume and surface area, integrated over its triangles with no voxels involved. The area is the sum ShapeKernel's `Measure.fGetSurfaceArea(Mesh)` computes; the volume is new. Use `voxels.toMesh().measure()` to cross-check `Voxels.properties()`, which fills a sealed cavity, or one whose openings are about two voxels wide or narrower, as PicoGK's `CalculateProperties` does; [memory and limits](https://github.com/taucad/picovoxel/blob/main/docs/memory-and-limits.md#known-limits) describes the limitation. ([#19](https://github.com/taucad/picovoxel/pull/19))

### 🩹 Fixes

- `createPico({ wasm })` and `createPicoRuntime({ wasm })` on both entries accept the exported `PicoWasmOverrides` type (`locateFile`, `mainScriptUrlOrBlob`, `instantiateWasm`, `wasmBinary`), so the documented forms typecheck under strict TypeScript and a misspelt key is a compile error. ([#22](https://github.com/taucad/picovoxel/pull/22))

### ❤️ Thank You

- Richard Fontein @rifont
