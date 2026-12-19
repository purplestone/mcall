# mcall

Lightweight function call management tool: **Debounce (delay / num), Throttle (gap), Concurrency Limiting (Batch), Manual Trigger (Wait)**.

[中文说明](./readme-zh.md)

## Installation

```bash
npm install mcall
```

## Runtime Environment

Supported in all JS runtimes including Node, browsers, and Web Workers. The `unref` in `close()` is a Node-specific optimization; other runtimes without this API simply skip it, without affecting timer release or behavioral consistency.

## Quick Start

```javascript
import Mcall from 'mcall';
// CJS: const Mcall = require('mcall');

const task = new Mcall();          // Default delay debounce
// const task = Mcall();           // Factory syntax equivalent

task.run(() => console.log('Task 1'));
task(() => console.log('Task 2')); // Instance is callable (typeof task === 'function', task instanceof Mcall), equivalent to task.run(fn); serialization / passing as a plain object does not preserve methods

// At t=0 Task 1 is replaced → drop(replaced-run); after 300ms only "Task 2" is output
```

## Five Modes

| Mode | Semantics | Default Window | leading Default | maxWait Default | Default Executed Count |
|---|---|---|---|---|---|
| `delay` | Time debounce | 300ms | false | 2000ms | Last entry |
| `num` | Count debounce | Closes window when count is reached or `maxWait` fallback | false | 2000ms | Last entry |
| `gap` | Throttle | 200ms | true | Not supported | First entry + last entry of each cycle |
| `batch` | Concurrency limiting | None | Not supported | Infinity | All |
| `wait` | Manual trigger | Window closed manually by `exec('end')` | false | Infinity | Last entry |

  - `maxWait` is the **window fallback time** in `delay` / `num` / `wait`, and the **per-task timeout** in `batch`.
  - When `leading: true`, the first entry executes immediately, so a single cycle may execute the first entry + the last entry.

## Constructor Parameters

```ts
const task = new Mcall({
  type?,          // 'delay' | 'num' | 'gap' | 'batch' | 'wait'
  delay?,         // > 0
  num?,           // positive integer
  gap?,           // > 0 (omitted = 200)
  batch?,         // positive integer
  wait?,          // primary parameter for wait mode: equivalent to maxWait (>= 0 or Infinity; omitted = Infinity)
  maxWait?,       // >= 0 or Infinity; 0/Infinity = disabled
  leading?,       // whether the first call executes immediately
  opt?: {         // advanced configuration
    pending?      // 'replace' (default) | 'save'; has no effect under batch
  },
  onRun?, onExec?, onExecAfter?, onExecDone?, onDrop?, onEnd?, onError?, onClose?
});
```

If `type` is omitted, the mode is inferred from the parameters; conflicting combinations throw an error directly:

| Combination Passed | Inferred Result |
|---|---|
| `{delay}` / `{}` / only common options (e.g. `{maxWait}` / `leading` / listeners) | delay mode |
| `{num}` / `{gap}` / `{batch}` | Corresponding mode |
| `{wait: <duration>}` | wait mode, `maxWait = wait` (`{type:'wait'}` is equivalent to pure manual, `maxWait = Infinity`) |
| `{delay, gap}` | delay mode, `maxWait = gap` |
| `{num, delay}` | num mode, `maxWait = delay` |
| `{batch, delay}` | batch mode, `maxWait = delay` |
| Other combinations of multiple primary parameters | Error |

`wait` and `maxWait` appearing together, or combined with other primary parameters → error.

## Instance Methods

| Method | Description | Returns |
|---|---|---|
| `task(fn: Function, arg?)` / `task.run(fn, arg?)` | Enqueue an execution function | `boolean` |
| `task.exec(endOpt?: 'end' \| { type: 'end' })` | Manual trigger; `'end'` / `{type:'end'}` closes the window (object/string equivalent; under paused, records the end intent, fulfilled on resume); throws under batch | Event / `undefined` / `'paused'` / `false` |
| `task.done()` | Promise that resolves when the next `end` is dispatched (never rejects) | `Promise<this>` |
| `task.pause(mode?: 'block' \| { type: 'block' })` | Pause triggering; `'block'` also ignores enqueue (object/string equivalent) | `this` |
| `task.resume()` | Runs one exec settlement and resumes (if no window and pending is retained → opens a window and starts timing; if already expired or end intent recorded → closes window) | `this` |
| `task.isPaused()` | Whether paused | `boolean` |
| `task.next(fn, arg?)` | Microtask enqueue (`run` semantics), safe re-entry within event callbacks | `this` |
| `task.cancel(fn, arg?)` | Cancels **all** pending entries matching the same `fn + arg` reference (each triggers `drop(cancelled)`) | `boolean` |
| `task.clear()` | Clears pending + resets timer/count, closes window and dispatches `end` | `this` |
| `task.set(opt)` | Validates new parameters first (throws on invalid, no flush), then flushes with old parameters and dispatches `end`, finally applies new parameters (cannot change `type`) | `this` |
| `task.close()` | Destroys the instance (idempotent, does not wait for running tasks) | `this` |
| `task.isClosed()` | Whether destroyed | `boolean` |
| `task.size()` | Number of retained entries (= `stats().pending`; excludes running, not guaranteed all to execute) | `number` |
| `task.on(name, cb)` / `task.off(name, cb)` | Event listeners | `this` |
| `task.stats()` | Runtime state (read-only) | `McallStats` |

```ts
type McallStats = {
  mode: McallMode;
  paused: boolean;        // Whether in paused state
  closed: boolean;        // Whether destroyed
  windowOpen: boolean;    // Whether the window is open
  pending: number;        // Number of retained pending entries (excludes running)
  active: number;         // Number of tasks invoked but not yet settled
};
```

After destruction, only `isClosed()` and `close()` are available; all other methods throw.

## Events

| Event | Timing | Special Capabilities |
|---|---|---|
| `run` | Before enqueue | Returning `false` intercepts enqueue: not enqueued, not counted toward num, dispatches `drop(result: 'false-run')`, still counts as one consumption |
| `exec` | Before calling fn | Return value decides which entry to execute: `false` intercepts (all `drop(result: 'false-exec')`); `number` specifies the index; `[fn, arg?]` replaces entirely; `[null \| undefined, arg]` replaces only arg; **the last valid return value takes effect** |
| `execAfter` | Immediately after fn returns (does not wait for async) | Includes `error` on synchronous throw |
| `execDone` | After synchronous return / synchronous throw, or after async settle | — |
| `drop` | Pending content is discarded | `result: replaced-run / replaced-exec / cleared / cancelled / closed / false-exec / false-run` |
| `end` | Cycle ends and `active == 0` | `errors?: unknown[]` (key omitted when no errors); `close()` exception: does not wait for settle, forces `end` |
| `error` | fn throw / reject; library internal diagnostics (event callback throws / invalid exec return value / read-only field TypeError) | If no `error` listener is registered, reported: fn errors are thrown after settlement (synchronous throw thrown; async reject goes to `unhandledRejection`; batch throws asynchronously after end); internal diagnostics go through `console.error` |
| `close` | Instance destroyed | — |

- Event callbacks **cannot directly call** `run/exec/clear/cancel/close/pause/resume/set`, which throws; for re-entry use `task.next()`. **The `close` event callback is an exception**: closed is already set before dispatch, so only `isClosed()` / `close()` are available (other methods throw).
- Under `save`, `exec` is the sole decision point: the listener may return `false` (intercept, all `drop(result: 'false-exec')`) / `number` (index) / `[fn, arg?]` (replace entirely) / `[null | undefined, arg]` (replace only arg); with no valid return value, the last entry is executed.
- Default `task.run() * N; await task.done(); task.close();` event order: run → drop * (N-1) → exec → execAfter → execDone → end → close. `Mcall({opt:{pending:'save'}})` event order: run → exec → drop * (N-1) → execAfter → execDone → end → close.

### Event Objects

```ts
type McallEvent =
  | { type: 'run'; fn: TaskFn; arg?: unknown }
  | { type: 'exec'; fn: TaskFn; arg?: unknown; pending?: ReadonlyArray<{ fn: TaskFn; arg?: unknown }> }
  | { type: 'execAfter'; fn: TaskFn; arg?: unknown; result?: unknown; error?: unknown }
  | { type: 'execDone'; fn: TaskFn; arg?: unknown; result?: unknown; error?: unknown }
  | { type: 'error'; error: unknown; fn?: TaskFn; arg?: unknown }
  | { type: 'drop'; fn: TaskFn; arg?: unknown; result: DropReason }
  | { type: 'end'; errors?: unknown[] }
  | { type: 'close' };
```

The `pending` of `exec` is an entry-level copy (excluding internal fields), provided only when `opt.pending:'save'` and an exec listener exists; like `type` / `result`, it is a read-only field, and writing to it in strict mode throws `TypeError`.

## Common Examples

### `delay` Time Debounce

```javascript
const task = new Mcall({ delay: 300, maxWait: 0 });  // Disable fallback

task(() => console.log('A'));                       // t=0
setTimeout(() => task(() => console.log('B')), 100);
setTimeout(() => task(() => console.log('C')), 200);
// At t≈500 executes C; A and B each trigger one drop(replaced-run)
```

With the default `maxWait: 2000`, the hard deadline = first run + `delay + maxWait` = 2300ms, at which point the last entry is forcibly executed.

```javascript
const task = new Mcall({ delay: 300, leading: true });

task(() => console.log('L0'));                       // t=0 executes L0 immediately
setTimeout(() => task(() => console.log('L1')), 100); // t=100 enqueues L1; at t≈400 executes and closes window
```

### `num` Count Debounce

```javascript
const task = new Mcall({ num: 2 });

task(() => console.log('First'));   // count 1
task(() => console.log('Second'));  // count reached, executes "Second" immediately and ends cycle
task(() => console.log('Third'));   // new cycle, count 1
task.exec();                        // executes "Third" early, count reset, window continues
```

`{ delay: 4000, num: 2 }` means count debounce + 4-second fallback.

### `gap` Throttle

```javascript
const task = new Mcall({ gap: 300 });

task(() => console.log('1'));  // t=0 executes immediately
task(() => console.log('2'));  // replaced by 3, drop(replaced-run)
task(() => console.log('3'));  // at t≈300 executes
```

Each cycle that closes the window and has consumption dispatches end.

### `batch` Concurrency Limiting

```javascript
const task = new Mcall({ batch: 2, onEnd: () => console.log('End') });
const job = (ms, tag) => () => new Promise(r => setTimeout(() => r(console.log(tag)), ms));

task(job(1000, 'First'));
task(job(1000, 'Second'));
task(job(1500, 'Third'));

// At t≈1000: First, Second
// At t≈2500: Third → End
```

Under `batch`, `exec()` throws.

A single task failure does not affect the queue continuing. `await task.done()` waits for the whole batch to finish (timed-out tasks are not counted).

> ⚠️ `maxWait` timeout **only releases the scheduling slot and ignores subsequent results; it does not terminate the function**, so real concurrency may exceed `batch`. To abort, check `error.code === 'MCALL_TIMEOUT'` in `onError` and abort your own `AbortController`.

```javascript
const task = new Mcall({ batch: 3 });
urls.forEach(u => task(() => fetch(u)));
await task.done();            // resolves after all settle
```

### `wait` Manual Trigger

```javascript
const task = new Mcall({ type: 'wait' });
// Equivalent syntax: new Mcall({ wait: 0 }) (disables fallback)
// new Mcall({ wait: 5000 }): one-shot timer expires 5s after window opens (subsequent run / exec() do not reset it): if pending exists executes the last entry and closes window; if no pending, closes window directly and dispatches end

task(() => console.log('Task 1'));
task(() => console.log('Task 2')); // Task 1 is replaced → drop(replaced-run)
task.exec();                  // Executes "Task 2", window continues
// await task.done();            // ⚠️ Will not finish
task.exec({ type: 'end' });   // Closes window and dispatches end (no pending); done() resolves only after async tasks settle
```

### Pause & Resume, Clear, Cancel, Destroy

```javascript
// running: clear and cancel
const task = new Mcall({ delay: 300 });
const fn = () => console.log('A');

task(fn);
task.cancel(fn);              // fn and arg must be the same reference (===); all matches are cancelled; cancellation counts as consumption and does not affect window timing
task(() => console.log('A'));
task.clear();                 // drop(cleared) → closes window → end (idle instances also dispatch end)

// paused: only records intent, fulfilled on resume()
const paused = new Mcall({ delay: 300 });
paused(() => console.log('A'));
paused.pause();               // Pause: already-armed timer is retained; on expiry only records end intent, no consumption
paused(() => console.log('B')); // Replaces old pending → drop(replaced-run); does not reset timer during pause
paused.resume();              // If expired or end intent recorded → executes B and closes window; if not expired and no end intent → executes B, window continues, waits for original timer (no re-timing)
paused.pause('block');        // Pause + completely ignore enqueue (equivalent to pause({ type: 'block' }), no events)
paused.clear();               // Records intent; fulfilled on resume() (clears pending → closes window → end)
paused.resume();
paused.close();               // Penetrates pause: drop(closed) → end → close (does not wait for running tasks)
```

## Glossary

| Term | Definition |
|---|---|
| Window / Cycle | The interval between first opening and closing the window (enqueue under `paused` does not open a window); `batch` has no window and is measured by "queue + running"; it ends when the queue is empty and `active == 0` (not called closing the window). |
| Open window | Opened on the first successful enqueue of the current cycle; enqueue under `paused` does not open a window, and timing starts only on `resume()`. |
| Close window | Ends the current cycle: timer expiry, count reached, `maxWait` fallback, or explicit instruction `exec('end')` / `clear()` / `set()` / `close()`. |
| Consumption | Pending content being handled is a consumption: executed, replaced (`replaced-run` / `replaced-exec`), cancelled, cleared, closed, intercepted (`false-exec`); a run intercepted by `onRun` also counts as one consumption (`false-run`). |
| end | Dispatched on window close only if **there was consumption within the window**; explicit instructions (`exec('end')` / `clear()` / `set()` / `close()`) follow an always-delivered path and dispatch even for idle instances; under paused, `exec('end')` / `clear()` / `set()` record intent, fulfilled on resume (`close()` penetrates); `batch` does not call it closing the window—it ends and dispatches `end` when the queue is empty and `active == 0`. |
| pending | Retained pending entries; under `opt.pending:'replace'` it is 0/1 (latest-wins overwrite), under `'save'` it is 0..N (appended, only one executed at exec time). |
| active | Number of functions invoked but not yet settled. |
| Fallback | `maxWait` expiry forces execution to prevent continuous calls from starving the task. |
| settle | fn synchronous return / async resolve or reject. |

## Core Rules

1. **latest-wins**: Except for `batch`, only one pending entry is executed per window (the last entry by default).
2. **Window and end**: The first successful enqueue opens the window (enqueue under `paused` does not open a window); when the window closes, if there was consumption within it → dispatch `end`, and `done()` resolves accordingly. **If async tasks have not settled, `end` is deferred** (`close()` and batch per-task timeout are exceptions). `batch` has no window: it ends and dispatches `end` when the queue is empty and `active == 0`.
3. **maxWait fallback**: Prevents continuous calls from starving the task; `0` or `Infinity` disables the fallback.
4. **`exec()` only consumes, does not close the window**: To end a cycle use `exec('end')`, `clear()`, `set()`, `close()`, or timer expiry / count reached. `batch` is the exception: `exec()` throws, `set()` does not flush, `maxWait` expiry only releases the slot; it ends when the queue is empty and `active == 0`.

## Notes

- `delay` / `gap` **as mode parameters** must be > 0.
- `exec()` only consumes pending and **does not close the window**; to end a cycle use `exec({ type: 'end' })`.
- `exec('end')` dispatches `end` even on an empty cycle (explicit end); under paused it records end intent, fulfilled on resume (`close()` penetrates); but if async tasks are running, it must wait for settle.
- The `exec` event returning `false` intercepts execution: all pending entries are discarded (`drop(result: 'false-exec')`), counted as one consumption (num reset), and the window advances as usual; returning `number` / `[fn, arg?]` executes the specified entry and discards the rest with `drop(result: 'replaced-exec')`.
- `cancel()` does not affect window timing; omitting `arg` is equivalent to `undefined`, not a wildcard; cancellation counts as consumption.
- `set()` first performs exec({type:'end'}) with the old parameters and dispatches `end` (**idle instances also dispatch**), with new parameters taking effect in the next cycle; under paused it only records intent, fulfilled on resume. `batch` has no window: `set()` takes effect immediately, with no flush and no `end` dispatch.
- `pause()` does not interrupt async functions already executing; enqueue under paused **does not open a window**, and during pause the **window timer** expiring only records end intent (the timeout timer of running tasks under `batch` is unaffected and still expires with `MCALL_TIMEOUT`); on `resume()`, if pending is retained and there was previously no window, a window is opened and timing starts (there was no timer before, so this is not re-timing).
- `close()` **does not interrupt and does not wait for** running tasks: it immediately closes the window (forcing `end` even if `active` has not settled) → dispatches `end` → `close`; subsequent results and errors are silently discarded, and timers are released (does not prevent the Node process from exiting).
- `onDrop` is expensive when discarding in large batches; listen only as needed.
- After registering an `error` listener (`onError` or `task.on('error', …)`), the library no longer outputs internal diagnostics to `console.error`: event callback throws, invalid `exec` return values, and read-only field write `TypeError`s are dispatched as `error` events instead, and are not counted in `end.errors`; when not registered, they are reported asynchronously via `console.error`.
- Execution functions are called directly as `fn(arg)` without binding `this`: in strict-mode functions `this` is `undefined`, in non-strict-mode functions it is `globalThis` (language behavior, the library does not intervene); returning a Promise / thenable is treated as async.
- Under `save`, `size()` / `stats().pending` report the number of retained entries (may be greater than 1); exec settlement executes only one, and the rest are `drop(replaced-exec)` / `drop(replaced-run)` depending on whether a listener exists.
- `onRun` only intercepts enqueue and is not an admission boundary: `[fn, arg]` injection does not go through `run` / `onRun` and does not count toward num enqueues.
- `resume()` performs one exec settlement (dispatches the `exec` event, which listeners may decide), then closes the window according to the end intent.
- `done()` waits for the next `end`: on an idle instance, first `const p = task.done()`, then finish with `exec('end')` / `clear()` / `set({})`, and finally `await p`; reversing the order will hang forever.
- Invalid method arguments (`pause` not `'block'` / `{type:'block'}`, `exec` not `'end'` / `{type:'end'}`, `run` not a function, `on` / `off` unknown event name) always throw `McallError` (`code = 'MCALL_INVALID_OPTION'`); `on` does not deduplicate (registering the same callback twice dispatches twice); `off` silently ignores unregistered callbacks.

## Exports and Types

```ts
import Mcall, { McallError } from 'mcall';
import type {
  McallOptions, McallMode, McallEventMap, McallEvent,
  ExecReturn, TaskFn, DropReason, EventName, McallStats
} from 'mcall';

type TaskFn = (arg?: unknown) => unknown;
type DropReason = 'replaced-run' | 'replaced-exec' | 'cleared' | 'cancelled' | 'closed' | 'false-exec' | 'false-run';
type EventName = 'run' | 'exec' | 'execAfter' | 'execDone' | 'drop' | 'end' | 'error' | 'close';
type ExecReturn = void | false | number | [TaskFn, unknown?] | [null | undefined, unknown];
type McallMode = 'delay' | 'num' | 'gap' | 'batch' | 'wait';

// Event objects are derived by type: McallEventMap[K] is the field shape of event K
type McallEventMap = { [K in McallEvent['type']]: Extract<McallEvent, { type: K }> };

type McallOptions = {
  type?: McallMode;
  delay?: number; num?: number; gap?: number; batch?: number; wait?: number;
  maxWait?: number;                          // >= 0 or Infinity; 0 / Infinity = disabled
  leading?: boolean;
  opt?: { pending?: 'replace' | 'save' };    // has no effect under batch
  onRun?: (e: McallEventMap['run']) => boolean | void;
  onExec?: (e: McallEventMap['exec']) => ExecReturn;
  onExecAfter?: (e: McallEventMap['execAfter']) => void;
  onExecDone?: (e: McallEventMap['execDone']) => void;
  onDrop?: (e: McallEventMap['drop']) => void;
  onEnd?: (e: McallEventMap['end']) => void;
  onError?: (e: McallEventMap['error']) => void;
  onClose?: (e: McallEventMap['close']) => void;
};
```

| `error.code` | Trigger Scenario |
|---|---|
| `MCALL_INVALID_OPTION` | Invalid parameters / unknown key / conflicting combination |
| `MCALL_TIMEOUT` | batch per-task timeout |
| `MCALL_BATCH_EXEC_UNSUPPORTED` | Calling `exec()` in batch mode |
| `MCALL_REENTRANT` | Directly calling restricted methods within event callbacks |

Judge errors **primarily by `code`, with `instanceof` as a secondary check** (to avoid inconsistency between dual package instances); errors produced by mcall itself (`MCALL_INVALID_OPTION` / `MCALL_TIMEOUT` / `MCALL_BATCH_EXEC_UNSUPPORTED` / `MCALL_REENTRANT`) are all `McallError`; errors thrown by execution functions are passed through as-is without wrapping.

## License

MIT
