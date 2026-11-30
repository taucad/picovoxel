#!/usr/bin/env node
// Records one CI-built wasm variant: emcc version, raw/gzip-9/brotli-11 bytes and
// sha256 for the glue and the module, written to build/wasm-<variant>.json (it
// travels in the wasm-<variant> artifact) and to the job summary. Then gates the
// module against its byte ceilings (create-repo §5.1): a breach fails the wasm
// job. Admission is a ceiling edit in the pull request that causes the growth,
// with the new measurement and its cause beside it.
//
// Raw is the artifact itself and has no allowance: the link is not
// byte-reproducible (the sha256 moves on a rebuild with no source change), but
// its SIZE does not move between builds of one tree: it held across twelve CI
// builds from the first two (runs 36306325041 at fe37d8f and 36311419247 at
// c8c6d0f) through main 5b45035, and across the three since the PruneFill fix.
// The compressed figures are what this host's zlib and brotli make of those
// bytes and they do move with the bytes (brotli-11 over one raw size: serial
// 540,207 to 540,950), so each ceiling is the largest CI measurement plus 0.5%,
// as in NanoRaster's check-wasm-size.mjs.
//
// Usage: EMCC_VERSION="$(emcc --version | head -n1)" node scripts/wasm-manifest.mjs <serial|multi>

import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const CEILINGS = {
  // emcc 5.0.1, local build of this tree (the same toolchain gave the CI figure
  // exactly before): 6,276,985 raw, +205,757 over 6,071,228. Measured causes:
  // the tape hoisting, the 3-D mask footprint, one-measure properties and the
  // heap-view glue +11,927; the OpenVDB exact adaptive merge (patches/openvdb/0002)
  // +15,242; adaptive meshing (0006), the runtime patches 0007-0009, the
  // fast-sweeping offset engine and the sub-voxel raycast the remaining
  // +178,588. gzip-9 1,311,196 and brotli-11 559,000; the compressed ceilings
  // are those plus 0.5%. Then 6,287,200 raw (+10,215, CI and a local build
  // agree): the fast-sweeping engine's moving-side re-sweep (ForgetMovingSide,
  // KeepLowerBounds) and its containment guard, which instantiates OpenVDB's
  // csgUnion and csgIntersection in src/pico-offset.cpp; gzip-9 1,315,332 and
  // brotli-11 559,928, plus 0.5%. Then 6,287,297 raw (+97, local build):
  // Library_nExceptionKind in src/pico-bulk.cpp, the typed catch that tells
  // std::bad_alloc from other native throws; gzip-9 1,315,904 and brotli-11
  // 559,462 stay under the compressed ceilings.
  // Emscripten 6.0.2 compresses worse at about the same raw size. CI run
  // 40266384206: 6,283,811 raw, 1,321,607 gzip, 563,493 brotli. Option A
  // admits only brotli +0.5%; the raw and gzip ceilings stay unchanged.
  // https://github.com/taucad/picovoxel/actions/runs/40266384206
  // Then CI run 41673216642: 6,281,314 raw, 1,323,354 gzip, 564,209 brotli.
  // Cause: the IL-lift tape opcodes (F32, LT, LE, EQ, SELECT, PAIR) in
  // src/pico-tape.cpp, in its scalar, SIMD, interval and shortening layers,
  // plus the checked render/intersect entries and Tape_EvaluatePoints. Raw and
  // brotli stay under their ceilings; gzip is admitted at that measurement
  // plus 0.5% (rounded up). Multi stays under all three in the same run.
  // https://github.com/taucad/picovoxel/actions/runs/41673216642
  // Then 6,324,876 raw (+43,562 over that run's 6,281,314, which a local build
  // of main reproduces byte for byte in all three sizes): src/pico-stream.cpp,
  // the slab mesher behind streamStl/streamMesh (it instantiates OpenVDB's
  // uniform VolumeToMesh passes per batch), the STL record writer and the
  // zero-copy mesh pointers, plus the streamed grid hash in src/pico-hash.cpp.
  // gzip-9 1,337,380 and brotli-11 572,487 (local build); the raw ceiling is
  // that measurement and the compressed ceilings are it plus 0.5% (rounded up).
  // Then 6,358,505 raw (+33,629, local build): src/pico-park.cpp, the grid
  // pager's park and restore with its encode arena, and the frame codec
  // (src/k7codec.c with LZ4's lz4.c). gzip-9 1,348,765 and brotli-11 581,546;
  // the raw ceiling is that measurement and the compressed ceilings are it
  // plus 0.5% (rounded up). Then 6,358,882 raw (+377, CI run on 1d1d0e1): the
  // review fixes to src/pico-park.cpp and src/k7codec.c (bounded block sizes,
  // reserved slot vectors, the non-allocating drain); gzip-9 1,348,449 and
  // brotli-11 581,324, plus 0.5%. Then 6,359,730 raw (+848, local build):
  // cooperative interruption, the Interrupter checks in the offset family,
  // voxelizer and mesher (patches/PicoGKRuntime/0010, patches/openvdb/0003) and
  // Library_pnInterruptWords in src/pico-bulk.cpp; gzip-9 1,353,436 and
  // brotli-11 581,183 stay under the compressed ceilings.
  serial: { raw: 6_359_730, gzip: 1_355_192, brotli: 584_231 },
  // emcc 5.0.1, the same local build: 6,335,092 raw (+198,128); gzip-9 1,355,263
  // and brotli-11 589,958, plus 0.5% for the compressed ceilings. Then 6,345,219
  // raw (+10,127, same cause as serial); gzip-9 1,357,291 and brotli-11 591,620,
  // plus 0.5%. Then 6,345,288 raw (+69, same cause as serial); gzip-9
  // 1,358,472 and brotli-11 590,867 stay under the compressed ceilings.
  // Emscripten 6.0.2, the same CI run and compression cause: 6,332,773 raw,
  // 1,379,202 gzip, 594,665 brotli. Option A admits these compressed sizes
  // +0.5% (rounded up); the raw ceiling stays unchanged. Both measurements
  // match the approved 6.0.2 probe, so neither exceeds its headroom.
  // Then 6,374,429 raw (+44,133 over main's 6,330,296, same cause as serial);
  // gzip-9 1,388,669 and brotli-11 605,530 (local build), plus 0.5%.
  // Then 6,409,397 raw (+34,968, same cause as serial, plus the pipelined
  // mode on the oneTBB pool); gzip-9 1,402,125 and brotli-11 612,776 (local
  // build), plus 0.5%. Then 6,409,935 raw (+538, CI run on 1d1d0e1): the
  // review fixes to src/pico-park.cpp (bounded block sizes, reserved slot
  // vectors, the non-allocating drain and the joined pipelined callbacks);
  // gzip-9 1,402,394 and brotli-11 612,731, plus 0.5%. Then 6,410,587 raw
  // (+652, local build, same cause as serial); gzip-9 1,403,977 and brotli-11
  // 613,808 stay under the compressed ceilings.
  multi: { raw: 6_410_587, gzip: 1_409_406, brotli: 615_795 },
};

/** Byte counts and digest for one file. */
const measure = (bytes) => ({
  raw: bytes.length,
  gzip: gzipSync(bytes, { level: 9 }).length,
  brotli: brotliCompressSync(bytes, {
    params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length },
  }).length,
  sha256: createHash('sha256').update(bytes).digest('hex'),
});

/**
 * The measurements over a ceiling, as human-readable strings.
 * @param {keyof typeof CEILINGS} variant
 * @param {{ raw: number, gzip: number, brotli: number }} wasm
 */
export const overCeilings = (variant, wasm) =>
  Object.entries(CEILINGS[variant])
    .filter(([kind, limit]) => wasm[kind] > limit)
    .map(([kind, limit]) => `${kind} ${wasm[kind]} > ${limit}`);

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const variant = process.argv[2];
  if (!(variant in CEILINGS)) throw new Error('usage: wasm-manifest.mjs <serial|multi>');
  const base = variant === 'multi' ? 'pico-multi' : 'pico';
  const files = Object.fromEntries(
    [`${base}.mjs`, `${base}.wasm`].map((name) => [name, measure(readFileSync(join(ROOT, 'src', name)))]),
  );
  const manifest = { variant, emcc: process.env.EMCC_VERSION ?? null, files };
  mkdirSync(join(ROOT, 'build'), { recursive: true });
  writeFileSync(join(ROOT, 'build', `wasm-${variant}.json`), `${JSON.stringify(manifest, null, 2)}\n`);

  const rows = Object.entries(files).map(
    ([name, { raw, gzip, brotli, sha256 }]) => `| ${name} | ${raw} | ${gzip} | ${brotli} | \`${sha256}\` |`,
  );
  const summary = [
    `### wasm (${variant})`,
    '',
    `${manifest.emcc ?? 'emcc version not recorded'}`,
    '',
    '| File | Raw | gzip-9 | brotli-11 | sha256 |',
    '| --- | ---: | ---: | ---: | --- |',
    ...rows,
    '',
  ].join('\n');
  process.stdout.write(`${summary}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`);
  const breaches = overCeilings(variant, files[`${base}.wasm`]);
  for (const breach of breaches) {
    process.stdout.write(
      `::error title=wasm byte ceiling::${base}.wasm ${breach}; raise the ceiling in scripts/wasm-manifest.mjs with the measured cause\n`,
    );
  }
  if (breaches.length > 0) process.exitCode = 1;
}
