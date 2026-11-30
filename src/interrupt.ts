// picovoxel/interrupt — cooperative in-call cancellation.
//
// The module holds two 32-bit words (Library_pnInterruptWords in
// src/pico-bulk.cpp, PicoGKInterrupt.h in patches/PicoGKRuntime/0010): nCall at
// +0, the epoch the next interruptible native call captures, and nCancel at +4,
// the epoch to stop. A call is interrupted while nCancel equals the epoch it
// captured, so a cancel aimed at a superseded call never stops the call after it.
// Epoch 0 means "no epoch". The module only reads the words; the host writes them
// with Atomics.
//
// A synchronous native call blocks the thread that made it, so only another
// agent can cancel it mid-call. On picovoxel/multi the memory is a
// SharedArrayBuffer that can be posted to a worker (or kept by the main thread).
// The serial module's memory is not shared, so there a cancel lands only between
// calls.
//
// Its own subpath rather than a session member: the root module and the facade
// objects (test/surface-manifest.json) stay as they are.
import { bindPicoRaw } from './raw.generated.ts';
import type { Pico } from './session.ts';

/**
 * Where a session's interrupt words live. Plain data: post it to the agent that
 * may cancel (a `SharedArrayBuffer` stays shared across `postMessage`) and pass
 * it to {@link cancelInterrupt} there.
 */
export interface InterruptWords {
  /** The module's memory. Shared on `picovoxel/multi`, a plain `ArrayBuffer` on the serial build. */
  readonly buffer: ArrayBufferLike;
  /** Index of the call word in an `Int32Array` over `buffer`; the cancel word is `index + 1`. */
  readonly index: number;
}

/** A session's interrupt control, from {@link createInterrupt}. */
export interface PicoInterrupt {
  /** The interrupt words, to hand to the agent that may cancel. */
  readonly words: InterruptWords;
  /**
   * True when `words.buffer` is a `SharedArrayBuffer`, so another agent can stop
   * a call in flight. False on the serial build or without shared memory: a
   * cancel then lands only between calls, and stops the next call of its epoch
   * at its first check.
   */
  readonly shared: boolean;
  /**
   * Opens a new epoch and returns it. The interruptible native calls started
   * after this capture it. Epochs count up from 1 and skip 0 when they wrap.
   */
  begin(): number;
  /**
   * Cancels `epoch`, by default the open one. A call of that epoch throws
   * `PicoError` with code `PICO_INTERRUPTED` at its next check and keeps
   * nothing: its operands are unchanged. A call of a later epoch is not stopped.
   */
  cancel(epoch?: number): void;
}

/**
 * Cancels `epoch` through `words`, by default the epoch open at the time of the
 * call. Needs no session, so it runs on any agent that received the words.
 *
 * The interruptible calls are the offset family (`offset`, `doubleOffset`,
 * `tripleOffset`, `smoothen` and their tuned engines), voxelizing a mesh, and
 * meshing. Other calls run to completion.
 */
export function cancelInterrupt(words: InterruptWords, epoch?: number): void {
  const view = new Int32Array(words.buffer);
  Atomics.store(view, words.index + 1, epoch ?? Atomics.load(view, words.index));
}

/**
 * Returns the interrupt control of `session`. Call `begin()` before a unit of
 * work, hand `words` to the agent that may cancel it, and catch
 * `PICO_INTERRUPTED` from the call that was stopped.
 *
 * @example
 * ```ts
 * import { createPico } from 'picovoxel/multi';
 * import { createInterrupt } from 'picovoxel/interrupt';
 *
 * const pk = await createPico();
 * const interrupt = createInterrupt(pk);
 * worker.postMessage(interrupt.words); // the worker calls cancelInterrupt(words, epoch)
 * const epoch = interrupt.begin();
 * ```
 */
export function createInterrupt(session: Pico): PicoInterrupt {
  const { module } = session;
  const index = bindPicoRaw(module).Library_pnInterruptWords() >>> 2;
  // Read the buffer at each use: a grown serial heap detaches the old one.
  const words: InterruptWords = {
    get buffer() {
      return module.wasmMemory?.buffer ?? module.HEAP32.buffer;
    },
    index,
  };
  return {
    words,
    shared: typeof SharedArrayBuffer !== 'undefined' && words.buffer instanceof SharedArrayBuffer,
    begin() {
      const view = new Int32Array(words.buffer);
      const next = (Atomics.load(view, words.index) + 1) | 0 || 1;
      Atomics.store(view, words.index, next);
      return next;
    },
    cancel(epoch) {
      cancelInterrupt(words, epoch);
    },
  };
}
