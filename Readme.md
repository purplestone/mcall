# mcall

Lightweight function call management tool: **Debounce (delay / num), Throttle (gap), concurrency limiting (Batch), and manual trigger (Wait)**.

[中文说明](./readme-zh.md)

## Installation

```bash
npm install mcall
```

## Runtime Environment

Supported in all JS runtimes, including Node, browsers, and Web Workers. `unref` in `close()` is a Node-specific optimization; when other runtimes do not have this API, it is skipped directly, without affecting timer release or behavioral consistency.

## Quick Start

```javascript
import Mcall from 'mcall';

const task = new Mcall();          // default delay debounce
// const task = Mcall();           // factory call is equivalent

task.run(() => console.log('Task 1'));
task(() => console.log('Task 2')); // the instance is callable (typeof task === 'function', task instanceof Mcall), equivalent to task.run(fn); serialization / passing as a plain object does not preserve methods

// At t=0 Task 1 is replaced → drop(replaced-run); after 300ms only "Task 2" is output
```

## Five Modes

| Mode | Semantics | Default window | leading default | maxWait default | Default executed entries | maxWait meaning |
|---|---|---|---|---|---|---|
| `delay` | Time debounce | 300ms | false | 2000ms | Last entry | Starts when the window opens (first successful enqueue); deadline is `delay + maxWait` |
| `num` | Count debounce | Closed when count reaches threshold | false | 2000ms | Last entry | Reset on each successful enqueue; deadline at `maxWait` |
| `gap` | Throttle | 200ms | true | Not supported | First entry + last entry per cycle | Not supported (passing it throws) |
| `batch` | Concurrency limit | None | Not supported | Infinity | All | Per-task timeout |
| `wait` | Manual trigger | Closed manually by `exec('end')` | false | Infinity | Last entry | Reset on each successful enqueue; deadline at `maxWait` |

  - The `maxWait` start point for `num` / `wait` is determined by `opt.cycle`; see the glossary for values and modes where it does not apply.
  - With `leading: true`, the first entry executes immediately, so a cycle may execute the first + last entries.


## Constructor Options

```ts
const task = new Mcall({
  type?,          // 'delay' | 'num' | 'gap' | 'batch' | 'wait'
  delay?,         // > 0
  num?,           // positive integer
  gap?,           // > 0 (omitted = 200)
  batch?,         // positive integer
  wait?,          // wait mode primary parameter: equivalent to maxWait (>= 0 or Infinity; omitted = Infinity)
  maxWait?,       // >= 0 or Infinity; 0/Infinity = disabled
  leading?,       // whether the first call executes immediately
  opt?: {         // advanced configuration options
    pending?      // 'replace' (default) | 'save'; not effective under batch
    cycle?        // 'run' (default) | 'open'; only num / wait; silently ignored for other modes
  },
  onRun?, onExec?, onExecAfter?, onExecDone?, onDrop?, onEnd?, onError?, onClose?
});
```

If `type` is omitted, it is inferred from the parameters; conflicting combinations throw directly:

| Provided combination | Inferred result |
|---|---|
| `{delay}` / `{}` / only common options (such as `{maxWait}` / `leading` / listeners) | delay mode |
| `{num}` / `{gap}` / `{batch}` | Corresponding mode |
| `{wait: <duration>}` | wait mode, `maxWait = wait` (`{type:'wait'}` is equivalent to pure manual, `maxWait = Infinity`) |
| `{delay, gap}` | delay mode, `maxWait = gap` |
| `{num, delay}` | num mode, `maxWait = delay` |
| `{batch, delay}` | batch mode, `maxWait = delay` |
| Other combinations of multiple primary parameters | Throw |

`wait` together with `maxWait`, or combined with other primary parameters → throw.

## Instance Methods

| Method | Description | Returns |
|---|---|---|
| `task(fn: Function, arg?)` / `task.run(fn, arg?)` | Enqueue an execution function | `boolean` |
| `task.exec(endOpt?: 'end' \| { type: 'end' })` | Manually trigger; `'end'` / `{type:'end'}` closes the window (object/string are equivalent; under paused, records end intent, fulfilled on resume); batch throws | Event / `undefined` / `'paused'` / `false` |
| `task.done()` | Promise that resolves when the next `end` is emitted (never rejects) | `Promise<this>` |
| `task.pause(mode?: 'block' \| { type: 'block' })` | Pause triggering; `'block'` also ignores enqueue (object/string are equivalent) | `this` |
| `task.resume()` | Perform one exec settlement and resume (if there is no window and pending is retained → open the window and start timing first; if expired or end intent has been recorded → close the window) | `this` |
| `task.isPaused()` | Whether paused | `boolean` |
| `task.next(fn, arg?)` | Enqueue in a microtask (`run` semantics), safe re-entry from event callbacks | `this` |
| `task.cancel(fn, arg?)` | Cancel **all** pending entries matching the same `fn + arg` reference (each `drop(cancelled)`) | `boolean` |
| `task.clear()` | Clear pending + reset timers/counts, close the window and emit `end` | `this` |
| `task.set(opt)` | Validate new options first (throw if invalid, no flush), then flush with old options and emit `end`, finally apply new options (cannot change `type`) | `this` |
| `task.close()` | Destroy the instance (idempotent, does not wait for running tasks) | `this` |
| `task.isClosed()` | Whether closed | `boolean` |
| `task.size()` | Number of retained entries (= `stats().pending`; excludes running entries, not guaranteed all execute) | `number` |
| `task.on(name, cb)` / `task.off(name, cb)` | Event listeners | `this` |
| `task.stats()` | Runtime state (read-only) | `McallStats` |

```ts
type McallStats = {
  mode: McallMode;
  paused: boolean;        // whether paused
  closed: boolean;        // whether closed
  windowOpen: boolean;    // whether the window is open
  pending: number;        // number of retained pending entries (excluding running)
  active: number;         // number of tasks called but not settled
};
```

After close, only `isClosed()` and `close()` are available; other methods throw.

## Events

| Event | Timing | Special behavior |
|---|---|---|
| `run` | Before enqueue | Returning `false` blocks enqueue: not enqueued, not counted for `num`, emits `drop(result: 'false-run')`, still counts as one consumption |
| `exec` | Before calling fn | Return value determines which entry executes: `false` blocks (drop all with `result: 'false-exec'`); `number` specifies the index; `[fn, arg?]` replaces the whole entry; `[null \| undefined, arg]` replaces only `arg`; **the last valid return value wins** |
| `execAfter` | Immediately after fn returns (without waiting for async) | Includes `error` on synchronous throw |
| `execDone` | After synchronous return / synchronous throw, or after async settle | — |
| `drop` | Pending content is discarded | `result: replaced-run / replaced-exec / cleared / cancelled / closed / false-exec / false-run` |
| `end` | Cycle ends and `active == 0` | `errors?: unknown[]` (key omitted when there are no errors); `close()` exception: does not wait for settle, forces `end` |
| `error` | fn throw / reject; library internal diagnostics (event callback throws / invalid exec return value / read-only field `TypeError`) | If no `error` listener is registered, report: after fn error cleanup, throw (synchronous throw is thrown; async reject goes through `unhandledRejection`; batch throws asynchronously after `end`); internal diagnostics via `console.error` |
| `close` | Instance destroyed | — |

- Event callbacks **cannot directly call** `run/exec/clear/cancel/close/pause/resume/set`; doing so throws. Use `task.next()` for re-entry. **`close` event callback exception**: `closed` is set before emission, so only `isClosed()` / `close()` are available (other methods throw).
- Under `save`, `exec` is the sole decision point: the listener may return `false` (block, drop all with `result: 'false-exec'`) / `number` (index) / `[fn, arg?]` (replace whole entry) / `[null | undefined, arg]` (replace only arg); if there is no valid return value, execute the last entry.
- Default `task.run() * N; await task.done(); task.close();` event order: run → drop * (N-1) → exec → execAfter → execDone → end → close. `Mcall({opt:{pending:'save'}})` event order: run → exec → drop * (N-1) → execAfter → execDone → end → close.

### Event Object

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

`exec`'s `pending` is an entry-level copy (without internal fields), provided only when `opt.pending:'save'` and an `exec` listener exists; like `type` / `result`, it is a read-only field; writing in strict mode throws `TypeError`.

## Common Examples

### `delay` Time Debounce

```javascript
const task = new Mcall({ delay: 300, maxWait: 0 });  // disable fallback

task(() => console.log('A'));                       // t=0
setTimeout(() => task(() => console.log('B')), 100);
setTimeout(() => task(() => console.log('C')), 200);
// At t≈500 execute C; A and B each trigger one drop(replaced-run)
```

With the default `maxWait: 2000`, the hard deadline = first run + `delay + maxWait` = 2300ms; at the deadline, force execute the last entry.

```javascript
const task = new Mcall({ delay: 300, leading: true });

task(() => console.log('L0'));                       // t=0 execute L0 immediately
setTimeout(() => task(() => console.log('L1')), 100); // t=100 enqueue L1; at t≈400 execute and close the window
```

### `num` Count Debounce

```javascript
const task = new Mcall({ num: 2 });

task(() => console.log('First'));   // count 1
task(() => console.log('Second'));  // count reached, immediately execute "Second" and end the cycle
task(() => console.log('Third'));   // new cycle, count 1
task.exec();                        // execute "Third" early, reset count, window continues
```

`{ delay: 4000, num: 2 }` means count debounce + 4-second fallback.

### `gap` Throttle

```javascript
const task = new Mcall({ gap: 300 });

task(() => console.log('1'));  // t=0 execute immediately
task(() => console.log('2'));  // replaced by 3, drop(replaced-run)
task(() => console.log('3'));  // at t≈300 execute
```

Every cycle that closes and has consumption emits `end`.

### `batch` Concurrency Limit

```javascript
const task = new Mcall({ batch: 2, onEnd: () => console.log('End') });
const job = (ms, tag) => () => new Promise(r => setTimeout(() => r(console.log(tag)), ms));

task(job(1000, 'First'));
task(job(1000, 'Second'));
task(job(1500, 'Third'));

// t≈1000: First, Second
// t≈2500: Third → End
```

Under `batch`, `exec()` throws.

A single task failure does not stop the queue. `await task.done()` waits for the whole batch to finish (timed-out tasks are not counted).

> ⚠️ A `maxWait` timeout **only releases the scheduling slot and ignores subsequent results; it does not terminate the function**. Actual concurrency may exceed `batch`. To stop work, check `error.code === 'MCALL_TIMEOUT'` in `onError` and abort your own `AbortController`.

```javascript
const task = new Mcall({ batch: 3 });
urls.forEach(u => task(() => fetch(u)));
await task.done();            // resolves after all settle
```

### `wait` Manual Trigger

```javascript
const task = new Mcall({ type: 'wait' });
// Equivalent form: new Mcall({ wait: 0 }) (disable fallback)
// new Mcall({ wait: 5000 }): expires 5s after the window opens; default opt.cycle:'run', each subsequent run resets 5s (exec() does not reset): if pending, execute the last entry and close the window; if no pending, close the window directly and emit end
// new Mcall({ wait: 5000, opt: { cycle: 'open' } }): one-shot timer; subsequent run does not reset

task(() => console.log('Task 1'));
task(() => console.log('Task 2')); // Task 1 is replaced → drop(replaced-run)
task.exec();                  // execute "Task 2", window continues
// await task.done();            // ⚠️ will not end
task.exec({ type: 'end' });   // close the window and emit end (no pending); done() resolves only after async tasks settle
```

### Pause and Resume, Clear, Cancel, Close

```javascript
// running: clear and cancel
const task = new Mcall({ delay: 300 });
const fn = () => console.log('A');

task(fn);
task.cancel(fn);              // fn and arg must be the same reference (===); if multiple entries match, cancel all; cancellation counts as consumption and does not affect window timing
task(() => console.log('A'));
task.clear();                 // drop(cleared) → close window → end (idle instance also emits end)

// paused: only records intent, fulfilled on resume()
const paused = new Mcall({ delay: 300 });
paused(() => console.log('A'));
paused.pause();               // pause: armed timer is retained; on expiry only records end intent, no consumption
paused(() => console.log('B')); // replaces old pending → drop(replaced-run); timing is not reset while paused
paused.resume();              // expired or end intent recorded → execute B and close window; not expired and no end intent → execute B, window continues and waits for original timer (no restart)
paused.pause('block');        // pause + completely ignore enqueue (equivalent to pause({ type: 'block' }), no events)
paused.clear();               // records intent; fulfilled on resume() (clear pending → close window → end)
paused.resume();
paused.close();               // bypasses pause: drop(closed) → end → close (does not wait for running tasks)
```

## Glossary

| Term | Definition |
|---|---|
| Window / cycle | The interval from first window open to window close (enqueue under `paused` does not open a window); `batch` has no window and is measured by "queue + running"; it ends when the queue is empty and `active == 0` (not called closing a window). |
| Open window | Opens on the first successful enqueue in the current cycle; enqueue under `paused` does not open a window; `resume()` opens the window and starts timing. |
| Close window | Ends the current cycle: timer expiry, count reached, `maxWait` fallback, or explicit command `exec('end')` / `clear()` / `set()` / `close()`. |
| Consumption | Pending content being processed is one consumption: executed, replaced (`replaced-run` / `replaced-exec`), canceled, cleared, closed, or blocked (`false-exec`); a run blocked by `onRun` also counts as one consumption (`false-run`). |
| end | Emitted when the window closes **only if there was consumption in the window**; explicit commands (`exec('end')` / `clear()` / `set()` / `close()`) emit on an always-delivered path, and idle instances also emit; under `paused`, `exec('end')` / `clear()` / `set()` record intent, fulfilled on resume (`close()` bypasses); `batch` is not called closing a window; it ends and emits `end` when the queue is empty and `active == 0`. |
| pending | Retained pending entries; under `opt.pending:'replace'`, 0/1 (latest-wins overwrite); under `'save'`, 0..N (append, only one executes on exec). |
| active | Number of tasks whose fn has been called but has not settled. |
| Fallback | `maxWait` expiry forces execution; the start point is determined by `opt.cycle` (`num` / `wait`); for `delay`, it is `delay + maxWait` after the window opens. |
| cycle | `opt.cycle`: the `maxWait` start anchor for `num` / `wait`. `'run'` (default) = reset on each successful enqueue; `'open'` = start at window open, subsequent `run` does not reset; under `delay` / `gap` / `batch`, it has no effect and does not throw (invalid values still throw). |
| settle | fn synchronous return / async resolve or reject. |

## Core Rules

1. **latest-wins**: Except for `batch`, a window executes only one pending entry (default: the last entry).
2. **Window and end**: The first successful enqueue opens the window (enqueue under `paused` does not open it); when the window closes with consumption → emit `end`, and `done()` resolves accordingly. **If async tasks have not settled, `end` is delayed** (`close()` and batch per-task timeout are exceptions). `batch` has no window: it ends and emits `end` when the queue is empty and `active == 0`.
3. **maxWait fallback**: For `num` / `wait`, it starts according to `opt.cycle` (default `run`: reset on each successful enqueue; `open`: start at window open); for `delay`, it is a hard deadline of `delay + maxWait` after the window opens; `0` or `Infinity` disables the fallback.
4. **`exec()` only consumes and does not close the window**: To end a cycle, use `exec('end')`, `clear()`, `set()`, `close()`, timer expiry, or count reached. `batch` exception: `exec()` throws, `set()` does not flush, and `maxWait` expiry only releases the slot; it ends when the queue is empty and `active == 0`.

## Notes

- `delay` / `gap` **as mode parameters** must be > 0.
- `exec()` only consumes pending and **does not close the window**; to end a cycle, use `exec({ type: 'end' })`.
- `exec('end')` emits `end` even in an empty cycle (explicit end); under paused it records end intent, fulfilled on resume (`close()` bypasses); but if async tasks are running, it must wait for settle.
- If the `exec` event returns `false`, execution is blocked: all pending entries are discarded (`drop(result: 'false-exec')`), the count is treated as one consumption (`num` reset), and the window advances as usual; returning `number` / `[fn, arg?]` executes the specified entry, and the rest `drop(result: 'replaced-exec')`.
- `cancel()` does not affect window timing; omitting `arg` is equivalent to `undefined`, not a wildcard; cancellation counts as consumption.
- `set()` first calls `exec({type:'end'})` with the old options and emits `end` (**idle instances also emit**); new options take effect in the next cycle; under paused it only records intent, fulfilled on resume. `batch` has no window: `set()` takes effect immediately, does not flush, and does not emit `end`.
- `pause()` does not interrupt already-running async functions; enqueue under paused **does not open the window**; during pause, window timer expiry only records end intent (`batch` running task timeout timers are unaffected and expire normally with `MCALL_TIMEOUT`); on `resume()`, if pending is retained and there was no prior window, it opens the window and starts timing (there was no timer before, so this is not a restart).
- `close()` **does not interrupt or wait for** running tasks: immediately close the window (`active` not settled still forces `end`) → emit `end` → `close`; subsequent results and errors are silently discarded, and timers are released (does not keep the Node process alive).
- `opt.cycle` only affects the `maxWait` start for `num` / `wait`: `'run'` (default) resets on each successful enqueue, `'open'` starts at window open and subsequent `run` does not reset; passing it for `delay` / `gap` / `batch` has no effect and does not throw (invalid values still throw `MCALL_INVALID_OPTION`); when modified with `set()`, it flushes with old options first and takes effect from the next cycle.
- `onDrop` can be expensive when discarding in large batches; listen only as needed.
- After registering an `error` listener (`onError` or `task.on('error', …)`), the library no longer outputs internal diagnostics to `console.error`: event callback throws, invalid `exec` return values, and read-only field write `TypeError`s are emitted as `error` events and are not included in `end.errors`; if not registered, they are reported asynchronously via `console.error`.
- Execution functions are called directly as `fn(arg)` without binding `this`: in strict-mode functions `this` is `undefined`, and in non-strict functions it is `globalThis` (language behavior; the library does not intervene); returning a Promise / thenable is treated as async.
- Under `save`, `size()` / `stats().pending` report the retained entry count (may be > 1); `exec` settlement executes only one entry, and the rest are `drop(replaced-exec)` / `drop(replaced-run)` depending on whether a listener exists.
- `onRun` only blocks enqueue and is not an admission boundary: `[fn, arg]` injection does not go through `run` / `onRun` and does not count toward the `num` enqueue count.
- `resume()` performs one `exec` settlement (emits `exec` event, can be decided by a listener), then closes the window according to end intent.
- `done()` waits for the next `end`: on an idle instance, first `const p = task.done()`, then finish with `exec('end')` / `clear()` / `set({})`, and finally `await p`; reversing the order hangs forever.
- Invalid method arguments (`pause` not `'block'` / `{type:'block'}`, `exec` not `'end'` / `{type:'end'}`, `run` not a function, `on` / `off` unknown event name) always throw `McallError` (`code = 'MCALL_INVALID_OPTION'`); `on` does not deduplicate (registering the same callback twice emits twice); `off` silently ignores an unregistered callback.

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
  opt?: {
    pending?: 'replace' | 'save';            // not effective under batch
    cycle?: 'run' | 'open';                  // only num / wait; silently ignored for other modes
  };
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

| `error.code` | Trigger scenario |
|---|---|
| `MCALL_INVALID_OPTION` | Invalid parameters / unknown key / conflicting combination |
| `MCALL_TIMEOUT` | batch per-task timeout |
| `MCALL_BATCH_EXEC_UNSUPPORTED` | Calling `exec()` in batch mode |
| `MCALL_REENTRANT` | Directly calling restricted methods from event callbacks |

Determine errors **primarily by `code`, secondarily by `instanceof`** (to avoid duplicate-package instance mismatch); errors produced by mcall itself (`MCALL_INVALID_OPTION` / `MCALL_TIMEOUT` / `MCALL_BATCH_EXEC_UNSUPPORTED` / `MCALL_REENTRANT`) are all `McallError`; errors thrown by execution functions pass through unchanged, without wrapping.

## License

MIT