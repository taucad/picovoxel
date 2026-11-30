// picovoxel/interrupt: cooperative in-call cancellation through the interrupt words.
//
// On the serial module a call blocks the only thread, so most tests cancel the
// epoch before the call starts: the call captures it and stops at its first
// check. The multi test cancels from a worker thread while the call runs. Every
// test checks that a stopped call keeps nothing (its operand hashes as before)
// and that the next epoch's call returns the bytes an uninterrupted call returns.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { afterAll, beforeAll, test, vi } from 'vitest';
import { PicoError } from '../src/errors.ts';
import { createPico, type Pico } from '../src/index.ts';
import * as interruptEntry from '../src/interrupt.ts';
import {
  cancelInterrupt,
  createInterrupt,
  type InterruptWords,
  type PicoInterrupt,
} from '../src/interrupt.ts';
import * as multiEntry from '../src/multi.ts';
import { bindPicoRaw } from '../src/raw.ts';

let pk: Pico;
let interrupt: PicoInterrupt;
beforeAll(async () => {
  pk = await createPico({ voxelSize: 0.5 });
  interrupt = createInterrupt(pk);
});
afterAll(() => pk.dispose());

function expectInterrupted(run: () => unknown): void {
  assert.throws(run, (error: unknown) => error instanceof PicoError && error.code === 'PICO_INTERRUPTED');
}

test('Library_pnInterruptWords: two aligned words the facade reads and writes', () => {
  const pointer = bindPicoRaw(pk.module).Library_pnInterruptWords() >>> 0;
  assert.equal(pointer % 4, 0);
  assert.equal(interrupt.words.index, pointer >>> 2);
  assert.equal(interrupt.shared, false, 'the serial module memory is not shared');
  const view = new Int32Array(interrupt.words.buffer);
  const epoch = interrupt.begin();
  assert.equal(view[interrupt.words.index], epoch);
  assert.equal(interrupt.begin(), epoch + 1, 'each begin opens the next epoch');
  cancelInterrupt(interrupt.words);
  assert.equal(view[interrupt.words.index + 1], epoch + 1, 'a bare cancel targets the open epoch');
  interrupt.cancel(7);
  assert.equal(view[interrupt.words.index + 1], 7);
});

test('epoch 0 is skipped when the counter wraps', () => {
  const view = new Int32Array(interrupt.words.buffer);
  view[interrupt.words.index] = -1;
  assert.equal(interrupt.begin(), 1);
});

test('a late cancel of an older epoch never replaces a newer one', () => {
  const view = new Int32Array(interrupt.words.buffer);
  const cancelWord = interrupt.words.index + 1;
  const older = interrupt.begin();
  const newer = interrupt.begin();
  assert.equal(view[cancelWord], older, 'begin sets the cancel word to the epoch it closes');
  interrupt.cancel(newer);
  interrupt.cancel(older);
  assert.equal(view[cancelWord], newer, 'the stale cancel was refused');
  const later = interrupt.begin();
  interrupt.cancel(later);
  assert.equal(view[cancelWord], later, 'a later epoch moves the word forward');
});

test('a wrapped counter never reuses an epoch with a cancel left on it', () => {
  const view = new Int32Array(interrupt.words.buffer);
  const cancelWord = interrupt.words.index + 1;
  view[interrupt.words.index] = -1;
  view[cancelWord] = 1;
  assert.equal(interrupt.begin(), 1);
  assert.equal(view[cancelWord], 0, 'the cancel left on the reused epoch was dropped');
  view[cancelWord] = 5;
  assert.equal(interrupt.begin(), 2);
  assert.equal(view[cancelWord], 1, 'a cancel ahead of the new epoch was dropped');
  const sphere = pk.createVoxels({ shape: 'sphere', radius: 3 });
  const before = sphere.gridHash().hash;
  const reference = sphere.offset({ distance: 1 }).gridHash().hash;
  interrupt.cancel(2);
  expectInterrupted(() => sphere.offset({ distance: 1 }));
  assert.equal(sphere.gridHash().hash, before);
  interrupt.begin();
  assert.equal(
    sphere.offset({ distance: 1 }).gridHash().hash,
    reference,
    'the next epoch runs to completion',
  );
  sphere.dispose();
});

test('the cancel word orders epochs across the sign bit', () => {
  const view = new Int32Array(interrupt.words.buffer);
  const cancelWord = interrupt.words.index + 1;
  view[interrupt.words.index] = 0x7fff_ffff;
  const epoch = interrupt.begin();
  assert.equal(epoch, -0x8000_0000, 'the counter crosses the sign bit');
  assert.equal(view[cancelWord], 0x7fff_ffff, 'the closed epoch is the cancel word');
  interrupt.cancel(0x7fff_fffe);
  assert.equal(view[cancelWord], 0x7fff_ffff, 'an older epoch is refused');
  interrupt.cancel(epoch);
  assert.equal(view[cancelWord], epoch, 'the open epoch is later, though negative');
  interrupt.begin();
});

test('a cancelled offset, smoothen and doubleOffset throw PICO_INTERRUPTED and keep nothing', () => {
  const sphere = pk.createVoxels({ shape: 'sphere', radius: 6 });
  const before = sphere.gridHash().hash;
  interrupt.begin();
  const reference = {
    offset: sphere.offset({ distance: 1 }).gridHash().hash,
    smoothen: sphere.smoothen({ distance: 1 }).gridHash().hash,
    doubleOffset: sphere.doubleOffset({ first: 1, second: -0.5 }).gridHash().hash,
  };
  interrupt.cancel(interrupt.begin());
  const allocated = pk.allocated.voxels;
  expectInterrupted(() => sphere.offset({ distance: 1 }));
  expectInterrupted(() => sphere.smoothen({ distance: 1 }));
  expectInterrupted(() => sphere.doubleOffset({ first: 1, second: -0.5 }));
  assert.equal(pk.allocated.voxels, allocated, 'the interrupted copies were freed');
  assert.equal(sphere.gridHash().hash, before, 'the operand is unchanged');
  interrupt.begin(); // a new epoch: the cancel aimed at the last one no longer applies
  assert.equal(sphere.offset({ distance: 1 }).gridHash().hash, reference.offset);
  assert.equal(sphere.smoothen({ distance: 1 }).gridHash().hash, reference.smoothen);
  assert.equal(sphere.doubleOffset({ first: 1, second: -0.5 }).gridHash().hash, reference.doubleOffset);
});

test('a cancelled voxelize and mesh throw PICO_INTERRUPTED; the next epoch matches', () => {
  const sphere = pk.createVoxels({ shape: 'sphere', radius: 6 });
  interrupt.begin();
  const mesh = sphere.toMesh();
  const voxelized = pk.createVoxels({ shape: 'empty' }).withMesh(mesh).gridHash().hash;
  const triangles = mesh.triangles;
  interrupt.cancel(interrupt.begin());
  expectInterrupted(() => pk.createVoxels({ shape: 'empty' }).withMesh(mesh));
  expectInterrupted(() => sphere.toMesh());
  interrupt.begin();
  assert.equal(pk.createVoxels({ shape: 'empty' }).withMesh(mesh).gridHash().hash, voxelized);
  assert.deepEqual(sphere.toMesh().triangles, triangles);
});

test('the tuned offset engines stop too (LevelSetFilter and the sweeping stage boundary)', () => {
  const sphere = pk.createVoxels({ shape: 'sphere', radius: 6 });
  interrupt.begin();
  const renorm = sphere.offset({ distance: 1, fastRenorm: true }).gridHash().hash;
  const sweep = sphere.offset({ distance: 1, fastSweeping: true }).gridHash().hash;
  interrupt.cancel(interrupt.begin());
  expectInterrupted(() => sphere.offset({ distance: 1, fastRenorm: true }));
  expectInterrupted(() => sphere.offset({ distance: 1, fastSweeping: true }));
  interrupt.begin();
  assert.equal(sphere.offset({ distance: 1, fastRenorm: true }).gridHash().hash, renorm);
  assert.equal(sphere.offset({ distance: 1, fastSweeping: true }).gridHash().hash, sweep);
});

test('picovoxel/interrupt: the subpath exports exactly its two functions, wired as its own entry', () => {
  assert.deepEqual(Object.keys(interruptEntry).sort(), ['cancelInterrupt', 'createInterrupt']);
  const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as {
    exports: Record<string, { import: { types: string; default: string } }>;
  };
  assert.deepEqual(manifest.exports['./interrupt']?.import, {
    types: './dist/interrupt.d.ts',
    default: './dist/interrupt.js',
  });
  assert.match(readFileSync('tsdown.config.ts', 'utf8'), /^ {4}interrupt: 'src\/interrupt\.ts',$/mu);
  // Consumer shape: the words are plain data a host posts, and the control is
  // the four members the API names.
  const words: InterruptWords = interrupt.words;
  assert.deepEqual(Object.keys(words).sort(), ['buffer', 'index']);
  assert.deepEqual(Object.keys(interrupt).sort(), ['begin', 'cancel', 'shared', 'words']);
  assert.equal(structuredClone(words).index, words.index, 'the words survive a structured clone');
});

test('shared is false without SharedArrayBuffer (a page that is not cross-origin isolated)', () => {
  vi.stubGlobal('SharedArrayBuffer', undefined);
  try {
    assert.equal(createInterrupt(pk).shared, false);
  } finally {
    vi.unstubAllGlobals();
  }
});

// The canceller: a second thread that holds the shared words, waits until the
// main thread opens the epoch after \`from\`, sleeps \`delay\` ms, cancels it and
// reports when.
const CANCELLER = `
const { parentPort, workerData } = require('node:worker_threads');
const { words, from, delay } = workerData;
const view = new Int32Array(words.buffer);
Atomics.wait(view, words.index, from);
const epoch = Atomics.load(view, words.index);
setTimeout(() => {
  Atomics.store(view, words.index + 1, epoch);
  parentPort.postMessage({ epoch, at: performance.timeOrigin + performance.now() });
}, delay);
`;

test('picovoxel/multi: a cancel from another thread stops an offset in flight and keeps nothing', async () => {
  const multi = await multiEntry.createPico({ voxelSize: 0.1 });
  try {
    const control = createInterrupt(multi);
    assert.equal(control.shared, true, 'the pthreads build shares its memory');
    assert.ok(control.words.buffer instanceof SharedArrayBuffer);
    const sphere = multi.createVoxels({ shape: 'sphere', radius: 6 });
    const before = sphere.gridHash().hash;
    const from = control.begin();
    let start = performance.now();
    const reference = sphere.offset({ distance: 1 }).gridHash().hash;
    const uninterrupted = performance.now() - start;
    const delay = uninterrupted / 4;

    const worker = new Worker(CANCELLER, {
      eval: true,
      workerData: { words: control.words, from, delay },
    });
    try {
      const cancelled = new Promise<{ epoch: number; at: number }>((resolve) =>
        worker.once('message', resolve),
      );
      await new Promise((resolve) => worker.once('online', resolve));
      const epoch = control.begin();
      Atomics.notify(new Int32Array(control.words.buffer), control.words.index);
      start = performance.now();
      expectInterrupted(() => sphere.offset({ distance: 1 }));
      const elapsed = performance.now() - start;
      const report = await cancelled;
      assert.equal(report.epoch, epoch, 'the canceller stopped the epoch the call captured');
      // The canceller's timer starts only after the notify above, so the cancel
      // lands at least `delay` after it. A call that ran that long had entered
      // native code before the cancel (Node timers may fire up to 1 ms early).
      assert.ok(
        elapsed >= delay - 2,
        `the cancel landed after the call started (${elapsed.toFixed(1)} ms, delay ${delay.toFixed(1)} ms)`,
      );
      assert.ok(
        elapsed < uninterrupted * 0.75,
        `the call stopped mid-flight (${elapsed.toFixed(1)} ms of ${uninterrupted.toFixed(1)} ms)`,
      );
    } finally {
      await worker.terminate();
    }
    assert.equal(sphere.gridHash().hash, before, 'the operand is unchanged');
    control.begin();
    assert.equal(
      sphere.offset({ distance: 1 }).gridHash().hash,
      reference,
      'the next epoch matches the cold call',
    );
  } finally {
    multi.dispose();
  }
});
