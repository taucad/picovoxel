// The oracle map: every export this repo adds to the ABI (a `PICOGK_API` in
// src/pico-*.cpp) names at least one test that checks it against an oracle —
// an analytic value, the upstream path it replaces, or a second independent
// path — not merely that it was called (R14 in tier2 proves that much).
//
// Each entry names the test by file and exact title; the test's body must
// reach the export (by name, or through the facade member given as `via`) and
// assert. A new export without an entry, a renamed test, or an entry whose
// export is gone fails here.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'vitest';
import { parseOwnExports } from '../scripts/parse-abi.mjs';

interface OracleTest {
  file: string;
  title: string;
  /**
   * What the test reaches the export through — a facade member, or a local
   * helper that calls one and asserts; default: the export's own name.
   */
  via?: string;
  oracle: string;
}

const TIER2 = 'tier2.test.mjs';

const ORACLES: Record<string, OracleTest[]> = {
  Mesh_GetVertices: [
    {
      file: TIER2,
      title: 'C9 — manual mesh construction, element access, bulk readback',
      oracle: 'per-element reads',
    },
    {
      file: 'bulk-mesh.test.mjs',
      title: 'bulk exports clamp to the caller buffer and report what they wrote',
      oracle: 'caller-buffer bounds',
    },
  ],
  Mesh_GetTriangles: [
    {
      file: TIER2,
      title: 'C9 — manual mesh construction, element access, bulk readback',
      oracle: 'per-element reads',
    },
  ],
  Mesh_AddVertices: [
    {
      file: TIER2,
      title: 'C9 — manual mesh construction, element access, bulk readback',
      oracle: 'per-element adds',
    },
    {
      file: 'bulk-mesh.test.mjs',
      title: 'R8 — bulk import refuses null/empty input without touching the mesh',
      oracle: 'a refused call appends nothing',
    },
  ],
  Mesh_AddTriangles: [
    {
      file: TIER2,
      title: 'C9 — manual mesh construction, element access, bulk readback',
      oracle: 'per-element adds',
    },
    {
      file: 'bulk-mesh.test.mjs',
      title: 'R8 — bulk import refuses null/empty input without touching the mesh',
      oracle: 'a refused call appends nothing',
    },
  ],
  Voxels_RenderImplicitTape: [
    {
      file: TIER2,
      title: 'C5 — implicit: JS SDF sphere matches the native primitive',
      oracle: 'the native sphere',
    },
    {
      file: 'tape.test.ts',
      title: 'tape gyroid is exactly the JS-callback gyroid: volume, counts, STL bytes',
      via: "shape: 'implicit'",
      oracle: 'the upstream callback fill, byte for byte',
    },
  ],
  Voxels_RenderImplicitTapeChecked: [
    {
      file: 'tape-lift-ops.test.ts',
      title:
        'the checked render renders a finite tape exactly as the plain one, and refuses a nonfinite sample',
      // Through the file's `render(tape, { checked: true })` helper, which calls the export.
      via: 'checked: true',
      oracle: 'the plain tape render, and an untouched target on a trap',
    },
  ],
  Voxels_IntersectImplicitTapeChecked: [
    {
      file: 'tape-lift-ops.test.ts',
      title: 'the checked intersect applies a finite mask and leaves the target untouched on a nonfinite one',
      oracle: 'the unmasked field, and its own grid hash on a trap',
    },
  ],
  Tape_EvaluatePoints: [
    {
      file: 'tape-lift-ops.test.ts',
      title: 'Tape_EvaluatePoints returns the fill\u2019s own value at each point, and validates its input',
      oracle: 'the same tape evaluated in JS doubles',
    },
  ],
  Voxels_RenderImplicitTapeCompose: [
    {
      file: TIER2,
      title: 'C5 — implicit: JS SDF sphere matches the native primitive',
      oracle: 'the native sphere',
    },
    {
      file: 'tape.test.ts',
      title: 'withImplicit(expression) composes into NON-empty voxels exactly like the callback',
      via: 'withImplicit',
      oracle: 'the upstream callback compose',
    },
  ],
  Voxels_IntersectImplicitTape: [
    {
      file: TIER2,
      title: 'C5 — implicit: JS SDF sphere matches the native primitive',
      oracle: 'the native sphere',
    },
    {
      file: 'intersect-implicit.test.ts',
      title: '1.0 mm: Fast ≡ the shipped tape path exactly; callback original matches under the R9 oracles',
      oracle: 'the fast pair, exactly',
    },
  ],
  Lattice_AddBeams: [
    {
      file: TIER2,
      title: 'C6 — bulk lattice authoring reconstructs the per-element lattice exactly',
      oracle: 'per-element authoring',
    },
    {
      file: 'lattice-polyline.test.ts',
      title: 'SK-0.3 — batched authoring is bit-identical to per-element crossings',
      via: 'addBeam',
      oracle: 'per-element crossings, bit for bit',
    },
  ],
  Library_nExceptionKind: [
    {
      file: 'errors.test.ts',
      title: 'Library_nExceptionKind — 1 for std::bad_alloc, 0 for another C++ throw or none',
      oracle: 'throws of known type: a real heap exhaustion and a bogus handle',
    },
  ],
  Library_pnInterruptWords: [
    {
      file: 'interrupt.test.ts',
      title: 'Library_pnInterruptWords: two aligned words the facade reads and writes',
      oracle: 'the words the facade wrote, read back from linear memory',
    },
    {
      file: 'interrupt.test.ts',
      title: 'a cancelled offset, smoothen and doubleOffset throw PICO_INTERRUPTED and keep nothing',
      via: 'interrupt.cancel(',
      oracle: 'the uninterrupted call, hash for hash',
    },
  ],
  Lattice_AddSpheres: [
    {
      file: TIER2,
      title: 'C6 — bulk lattice authoring reconstructs the per-element lattice exactly',
      oracle: 'per-element authoring',
    },
    {
      file: 'lattice-polyline.test.ts',
      title: 'SK-0.3 — batched authoring is bit-identical to per-element crossings',
      via: 'addSphere',
      oracle: 'per-element crossings, bit for bit',
    },
  ],
  Voxels_GetProperties: [
    {
      file: TIER2,
      title: 'C1 — voxel creation: sphere/capsule/copy/mesh-shell vs analytic volume',
      oracle: 'analytic volume',
    },
    {
      file: 'voxels-properties.test.ts',
      title: 'properties().area is the level-set surface area',
      via: 'properties()',
      oracle: 'analytic surface area',
    },
  ],
  Voxels_GetGridHash: [
    {
      file: TIER2,
      title: 'C17 — grid hash: stable, representation-blind, content-sensitive',
      oracle: 'stability, representation blindness, content sensitivity',
    },
    {
      file: 'grid-hash.test.ts',
      title: 'G0 grid hash — content changes move the hash (mutation test)',
      via: 'gridHash()',
      oracle: 'mutations move the hash',
    },
  ],
  Voxels_GetGridHashCopy: [
    {
      file: TIER2,
      title: 'C17 — grid hash: stable, representation-blind, content-sensitive',
      oracle: 'the streamed hash, grid by grid',
    },
    {
      file: 'cpp-coverage-gaps.test.ts',
      title: 'the streamed grid hash equals the copy-based oracle on foreign trees',
      oracle: 'the streamed hash of tiles, leaves and root entries',
    },
  ],
  Voxels_DensifyInterior: [
    {
      file: TIER2,
      title: 'C17 — grid hash: stable, representation-blind, content-sensitive',
      oracle: 'the hash of the same field',
    },
    {
      file: 'grid-hash.test.ts',
      title: 'G0 grid hash — tile vs dense-leaf encodings of one field hash equal',
      via: 'densifyInterior()',
      oracle: 'the hash of the same field',
    },
  ],
  Voxels_OffsetTuned: [
    { file: TIER2, title: 'C3 — offsets: analytic growth; double/triple offset', oracle: 'analytic growth' },
    {
      file: 'voxels-offsets.test.ts',
      title: 'Voxels_OffsetTuned with default settings IS the untuned export (bit-exact)',
      oracle: 'the untuned upstream export, bit for bit',
    },
  ],
  Voxels_RenderLatticeTubes: [
    {
      file: TIER2,
      title: 'C6 — tube-complex lattice lane agrees with the serial lane on every beam case',
      oracle: 'the serial upstream lattice renderer',
    },
    {
      file: TIER2,
      title: 'C6 — nested-radius beam: the tube lane is right and the serial lane is not (U23)',
      oracle: 'analytic volume where upstream is wrong',
    },
  ],
  Voxels_hBoolAddCopy: [
    {
      file: TIER2,
      title: 'C18 — csg*Copy: value-identical to the mutating path, inputs untouched',
      oracle: 'the mutating upstream boolean',
    },
    {
      file: 'booleans-copy.test.ts',
      title: 'variadic union/subtract chain pairwise ≡ sequential pairs',
      via: 'union(',
      oracle: 'sequential pairs',
    },
  ],
  Voxels_hBoolSubtractCopy: [
    {
      file: TIER2,
      title: 'C18 — csg*Copy: value-identical to the mutating path, inputs untouched',
      oracle: 'the mutating upstream boolean',
    },
    {
      file: 'booleans-copy.test.ts',
      title: 'variadic union/subtract chain pairwise ≡ sequential pairs',
      via: 'subtract(',
      oracle: 'sequential pairs',
    },
  ],
  Voxels_hBoolIntersectCopy: [
    {
      file: TIER2,
      title: 'C18 — csg*Copy: value-identical to the mutating path, inputs untouched',
      oracle: 'the mutating upstream boolean',
    },
  ],
  Voxels_bIsEqualFast: [
    {
      file: TIER2,
      title: 'C18 — csg*Copy: value-identical to the mutating path, inputs untouched',
      oracle: "the dense upstream Voxels_bIsEqual's verdict",
    },
    {
      file: 'bisequal.test.ts',
      title: 'equal / sign-differ / coincident-surface verdicts, upstream-identical',
      via: 'agree(', // calls voxels.equals() both ways and asserts it against the raw scan
      oracle: "the dense upstream scan's verdict, both operand orders",
    },
  ],
  Voxels_ProjectZSliceFast: [
    {
      file: TIER2,
      title: 'C19 — ProjectZSliceFast: upstream-identical at 1.0 mm, corrected seal elsewhere',
      oracle: 'the upstream export where the seal counts coincide',
    },
    {
      file: 'zslice.test.ts',
      title: 'direct per-column min oracle on an analytic sphere, both directions',
      via: 'projectZSlice',
      oracle: 'a per-column minimum computed directly',
    },
  ],
  Voxels_IntersectImplicitFast: [
    {
      file: TIER2,
      title: 'C20 — IntersectImplicit{,Tape}Fast: cross-path exact, content-sensitive',
      oracle: 'the tape path, exactly',
    },
  ],
  Voxels_IntersectImplicitTapeFast: [
    {
      file: TIER2,
      title: 'C20 — IntersectImplicit{,Tape}Fast: cross-path exact, content-sensitive',
      oracle: 'the callback path, exactly',
    },
    {
      file: 'tape.test.ts',
      title: 'maskedByImplicit(expression) is exactly the callback gyroid-in-sphere',
      via: 'maskedByImplicit',
      oracle: 'the callback path, byte for byte',
    },
  ],
  Voxels_RayCastBatch: [
    {
      file: TIER2,
      title: 'C21 — RayCastBatch/ClosestPointBatch: counts and content sane',
      oracle: 'analytic sphere hits',
    },
    {
      file: 'query-batch.test.ts',
      title: 'raycastBatch ≡ serial raycastToSurface, exact per ray, hit/miss 100% off-grazing',
      via: 'raycastBatch',
      oracle: 'the serial upstream raycast, per ray',
    },
  ],
  Voxels_RayCastBatchSubVoxel: [
    {
      file: 'query-batch.test.ts',
      title: 'raycastBatch subVoxel: the truncated hits moved onto the surface, misses unchanged',
      via: 'raycastBatch',
      oracle: 'the analytic sphere and the truncated hit',
    },
  ],
  Mesh_pVertexData: [
    {
      file: TIER2,
      title: 'C22 — mesh streams: zero-copy readback, STL records, slab mesher ≡ the whole mesh',
      oracle: 'the bulk copy-out exports',
    },
    {
      file: 'streaming.test.ts',
      title: 'mesh readback copies straight out of the mesh, with no staging buffer',
      via: 'vertices',
      oracle: 'the bytes before and after',
    },
  ],
  Mesh_pTriangleData: [
    {
      file: TIER2,
      title: 'C22 — mesh streams: zero-copy readback, STL records, slab mesher ≡ the whole mesh',
      oracle: 'the bulk copy-out exports',
    },
  ],
  Mesh_GetStlRecords: [
    {
      file: TIER2,
      title: 'C22 — mesh streams: zero-copy readback, STL records, slab mesher ≡ the whole mesh',
      oracle: 'the whole-mesh records, and range clamping',
    },
    {
      file: 'streaming.test.ts',
      title: 'toStl() and mesh.streamStl() write the bytes of the JavaScript STL writer',
      via: 'streamStl',
      oracle: 'writeStlBytes over the same arrays',
    },
  ],
  MeshStream_pCreate: [
    {
      file: TIER2,
      title: 'C22 — mesh streams: zero-copy readback, STL records, slab mesher ≡ the whole mesh',
      oracle: 'the monolithic mesh, and an unknown mode',
    },
    {
      file: 'streaming.test.ts',
      title: 'voxels.streamStl writes the bytes of toMesh().toStl() at every batch and chunk size',
      via: 'streamStl',
      oracle: 'toMesh().toStl()',
    },
  ],
  MeshStream_nNext: [
    {
      file: TIER2,
      title: 'C22 — mesh streams: zero-copy readback, STL records, slab mesher ≡ the whole mesh',
      oracle: 'the monolithic mesh',
    },
    {
      file: 'streaming.test.ts',
      title: 'voxels.streamStl writes the bytes of toMesh().toStl() at every batch and chunk size',
      via: 'streamStl',
      oracle: 'toMesh().toStl()',
    },
  ],
  MeshStream_pData: [
    {
      file: TIER2,
      title: 'C22 — mesh streams: zero-copy readback, STL records, slab mesher ≡ the whole mesh',
      oracle: 'the whole-mesh records and vertices',
    },
    {
      file: 'streaming.test.ts',
      title: 'voxels.streamStl writes the bytes of toMesh().toStl() at every batch and chunk size',
      via: 'streamStl',
      oracle: 'toMesh().toStl()',
    },
  ],
  MeshStream_nDataBytes: [
    {
      file: TIER2,
      title: 'C22 — mesh streams: zero-copy readback, STL records, slab mesher ≡ the whole mesh',
      oracle: 'the whole-mesh records and vertices',
    },
    {
      file: 'streaming.test.ts',
      title: 'voxels.streamStl writes the bytes of toMesh().toStl() at every batch and chunk size',
      via: 'streamStl',
      oracle: 'toMesh().toStl()',
    },
  ],
  MeshStream_pTriangles: [
    {
      file: TIER2,
      title: 'C22 — mesh streams: zero-copy readback, STL records, slab mesher ≡ the whole mesh',
      oracle: 'the whole-mesh triangles',
    },
    {
      file: 'streaming.test.ts',
      title: 'streamMesh concatenates to the toMesh() arrays, element for element',
      via: 'streamMesh',
      oracle: 'toMesh()',
    },
  ],
  MeshStream_nTriangleIndices: [
    {
      file: TIER2,
      title: 'C22 — mesh streams: zero-copy readback, STL records, slab mesher ≡ the whole mesh',
      oracle: 'the whole-mesh triangles',
    },
    {
      file: 'streaming.test.ts',
      title: 'streamMesh concatenates to the toMesh() arrays, element for element',
      via: 'streamMesh',
      oracle: 'toMesh()',
    },
  ],
  MeshStream_dTriangleCount: [
    {
      file: TIER2,
      title: 'C22 — mesh streams: zero-copy readback, STL records, slab mesher ≡ the whole mesh',
      oracle: 'the mesh triangle count',
    },
    {
      file: 'streaming.test.ts',
      title: 'voxels.streamStl writes the bytes of toMesh().toStl() at every batch and chunk size',
      via: 'streamStl',
      oracle: 'toMesh().toStl()',
    },
  ],
  MeshStream_dVertexCount: [
    {
      file: TIER2,
      title: 'C22 — mesh streams: zero-copy readback, STL records, slab mesher ≡ the whole mesh',
      oracle: 'the mesh vertex count',
    },
    {
      file: 'streaming.test.ts',
      title: 'streamMesh concatenates to the toMesh() arrays, element for element',
      via: 'streamMesh',
      oracle: 'toMesh()',
    },
  ],
  MeshStream_Destroy: [
    {
      file: TIER2,
      title: 'C22 — mesh streams: zero-copy readback, STL records, slab mesher ≡ the whole mesh',
      oracle: 'every stream drained and freed',
    },
    {
      file: 'streaming.test.ts',
      title: 'voxels.streamStl writes the bytes of toMesh().toStl() at every batch and chunk size',
      via: 'streamStl',
      oracle: 'toMesh().toStl()',
    },
  ],
  Voxels_ClosestPointBatch: [
    {
      file: TIER2,
      title: 'C21 — RayCastBatch/ClosestPointBatch: counts and content sane',
      oracle: 'analytic sphere',
    },
    {
      file: 'query-batch.test.ts',
      title: 'closestPointsOnSurface: sub-voxel, in-band, within one voxel of the true minimum',
      via: 'closestPointsOnSurface',
      oracle: 'the true minimum distance',
    },
  ],
  K7_nPark: [
    {
      file: 'pager-k7.test.ts',
      title:
        'K15-1 / K17-1 (I3): frames are byte-identical across serial, pooled and pipelined, any slot count',
      via: 'h.park(',
      oracle: 'the serial encoder’s frames, byte for byte',
    },
  ],
  K7_hRestore: [
    {
      file: 'pager-k7.test.ts',
      title:
        'K15-2: round trip — gridHash after park and restore, every mode and both codecs, destructive or not',
      via: 'h.restore(',
      oracle: 'the gridHash of the grid before it was parked',
    },
  ],
  K7_nArena: [
    {
      file: 'pager-k7.test.ts',
      title: 'K15-3 (D13): on a full heap the park runs on the reserve, and the restore matches',
      via: 'h.arena(',
      oracle: 'a park on an exhausted heap completes only on the reserve',
    },
  ],
  K7_nRearm: [
    {
      file: 'pager-k7.test.ts',
      title: 'K15-3 (D13): on a full heap the park runs on the reserve, and the restore matches',
      oracle: 'the reserve is held again once the parked grid is freed',
    },
  ],
  K7_nLastError: [
    {
      file: 'pager-k7.test.ts',
      title: 'K15-8: an unsupported codec fails the configuration check as the "other" error, grid intact',
      via: 'lastError',
      oracle: 'error 2 with the grid hash unchanged',
    },
    {
      file: 'pager-k7.test.ts',
      title: 'K15-5: a restore on a full heap is out of memory, and the image restores once memory is back',
      via: 'lastError',
      oracle: 'error 1 on an exhausted heap, then a matching restore',
    },
  ],
};

const ROOT = join(import.meta.dirname, '..');
const ownExports = readdirSync(join(ROOT, 'src'))
  .filter((file) => /^pico-[a-z-]+\.cpp$/u.test(file))
  .flatMap((file) => parseOwnExports(readFileSync(join(ROOT, 'src', file), 'utf8')) as { name: string }[])
  .map((fn) => fn.name)
  .sort();

/** The body of the top-level test titled `title`: up to the next top-level test, or the end of the file. */
const testBody = (file: string, title: string): string | undefined => {
  const source = readFileSync(join(import.meta.dirname, file), 'utf8');
  const start = ['"', "'", '`']
    .map((quote) => source.indexOf(`\ntest(${quote}${title}${quote}`))
    .find((index) => index >= 0);
  if (start === undefined) return undefined;
  const next = source.indexOf('\ntest(', start + 1);
  return source.slice(start, next === -1 ? undefined : next);
};

test('every own export has an entry, and every entry is an own export', () => {
  assert.ok(ownExports.length > 0);
  assert.deepEqual(
    Object.keys(ORACLES).sort(),
    ownExports,
    'test/oracle-map.test.ts must map every PICOGK_API in src/pico-*.cpp to an oracle-bearing test',
  );
});

for (const [name, tests] of Object.entries(ORACLES)) {
  test(`${name}: its oracle tests exist, reach it and assert`, () => {
    assert.ok(tests.length > 0, `${name} names no oracle test`);
    for (const { file, title, via = name } of tests) {
      const body = testBody(file, title);
      assert.ok(body, `test/${file} has no top-level test titled "${title}"`);
      assert.ok(body.includes(via), `"${title}" (test/${file}) never reaches ${name} through ${via}`);
      assert.match(body, /\bassert\b|\bexpect\(/u, `"${title}" (test/${file}) asserts nothing`);
    }
  });
}
