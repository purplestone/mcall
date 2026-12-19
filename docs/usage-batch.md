# `batch` 模式使用说明

`batch` 模式提供并发限流：不超时的情况下，最多 `batch` 个任务同时执行，其余任务进入队列等待槽位释放。与其它模式不同，`batch` **没有窗口概念**：不以 `maxWait` 兜底关窗，而是把 `maxWait` 作为**单任务超时**。队列清空且所有运行中任务 settle（或超时移出）后，派发一次 `end`。

```javascript
import Mcall from 'mcall';
const task = new Mcall({ batch: 3 }); // 最多 3 个并发
```

## 先记住 batch 模式核心规则 <!-- U-24 -->

- `batch` 必须是正整数；`maxWait` 表示单个任务的最大执行时间（`>=0` 或 `Infinity`；`0`/`Infinity` 关闭超时）。
- 无窗口：入队即追加到队列尾部；调度器在 `active < batch` 时立即取出并执行。
- 默认 `opt.pending` 不生效，所有任务按 FIFO 顺序全部执行（latest-wins 不适用）。
- `maxWait` 超时**只释放调度槽位、不终止函数**：已超时任务移出 `active`，后续 settle/reject 静默丢弃，不再派发 `execDone`，`end` 不等它。实际并发可能超过 `batch`。
- 单个任务失败（throw/reject）不影响队列继续；错误通过 `onError` 实时捕获或 `end.errors` 事后读取。
- `done()` 等待「队列清空且 `active == 0`（不含超时任务）」后 resolve，**永不 reject**。
- `exec()` / `exec({type:'end'})` 在 batch 模式下抛错；`leading` 参数非法。
- `set({ batch, maxWait })` 立即生效：不 flush、不派发 `end`，仅影响后续新调度；已运行任务的超时计时器不重设、已占槽位不回收。
- `pause()` / `pause('block')` 暂停调度新任务，正在运行的任务继续；`resume()` 恢复调度。
- `clear()` 清空 pending 队列（逐条 `drop(cleared)`），运行中任务继续；队列空且 `active == 0` 时派发 `end`。
- `close()` 清空 pending（逐条 `drop(closed)`），停止全部计时器，强制 `end`（不等运行中任务），随后派发 `close`。

---

## 场景 1：基础并发限流与队列 <!-- U-25 -->

`batch: 2` 时，前两个任务立即执行，第三个排队；每次有任务 settle，就从队列取出下一个执行。

```javascript
const task = new Mcall({ batch: 2 });
const job = (ms, tag) => () => new Promise(r => setTimeout(() => r(console.log(tag)), ms));

task(job(1000, '第一次'));
task(job(1000, '第二次'));
task(job(1500, '第三次'));

// t≈1000：第一次、第二次完成，slot 释放
// 第三次立即开始，t≈2500 完成
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task 调度器
  participant F1 as 任务1
  participant F2 as 任务2
  participant F3 as 任务3

  C->>T: run(fn1)
  T->>F1: active=1，立即执行 fn1
  C->>T: run(fn2)
  T->>F2: active=2，立即执行 fn2
  C->>T: run(fn3)
  Note over T: active=2 已达上限，fn3 进入 pending 队列

  F1-->>T: t=1000 settle
  F2-->>T: t=1000 settle
  Note over T: active 降至 0，从队列取出 fn3
  T->>F3: active=1，执行 fn3
  F3-->>T: t=2500 settle
  Note over T: 队列空且 active=0 → 派发 end
```

边界：若任务同步完成或很快 settle，队列会迅速消化，看起来像“流水线”。`batch` 保证的是**同时占用的调度槽位不超过 `batch` 个**；超时只释放槽位、函数仍在运行，真实并发可能超过 `batch`。

---

## 场景 2：`maxWait` 单任务超时 —— 释放槽位但不终止函数 <!-- U-26 -->

`maxWait` 在 batch 中每个任务从开始执行起独立计时，到期时：

1. 记 `error.code = 'MCALL_TIMEOUT'`（触发 `onError`，并计入 `end.errors`）；
2. 该任务移出 `active`，**槽位立即释放**，调度器可以从队列取下一个；
3. 该任务后续 resolve/reject 被静默丢弃，不派发 `execDone`；
4. **函数本体不会被 abort**——仍在后台运行，可能造成真实并发超过 `batch`。

```javascript
const task = new Mcall({ batch: 1, maxWait: 500 });

task(() => new Promise(r => setTimeout(r, 2000))); // 超时，2s 后才会 settle
task(() => console.log('第二任务'));               // 500ms 超时后立即执行（不等第一个结束）

// t=0   ：任务1 开始，active=1，arm 500ms 超时
// t=500  ：任务1 超时 → MCALL_TIMEOUT，active=0，任务2 立即执行
// t≈500+：任务2 执行（可能同步完成）→ end（任务1 尚未 settle 但已移出 active）
// t=2000 ：任务1 真正 settle，结果被丢弃（无 execDone）
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task 调度器
  participant F1 as 任务1（异步慢）
  participant F2 as 任务2
  participant E as onError

  C->>T: run(fn1)
  T->>F1: active=1，执行 fn1，arm 500ms 超时
  C->>T: run(fn2)
  Note over T: active=1 满，fn2 排队

  Note over T: t=500 超时
  T->>E: error({code:'MCALL_TIMEOUT', fn: fn1})
  T->>T: fn1 移出 active，槽位释放
  T->>F2: 从队列取 fn2，active=1，执行
  F2-->>T: 同步完成 settle
  T->>T: active=0，队列空 → 派发 end

  Note over F1: t=2000 fn1 才 settle
  F1-->>T: resolve（静默丢弃，无 execDone）
```

**为什么真实并发可能超过 batch？** 因为超时只是“不再等待”，函数本身无法被强制终止。如果需要真正中止，必须在 `onError` 中判断 `MCALL_TIMEOUT` 并 abort 自己持有的 `AbortController`：

```javascript
const acs = new Map();
const make = url => {
  const ac = new AbortController();
  const fn = () => fetch(url, { signal: ac.signal });
  acs.set(fn, ac);
  return fn;
};
const task = new Mcall({
  batch: 2,
  maxWait: 500,
  onError: ({ fn, error }) => {
    if (error?.code === 'MCALL_TIMEOUT') {
      acs.get(fn)?.abort();
      acs.delete(fn);
    }
  },
  onExecDone: ({ fn }) => acs.delete(fn),
});
```

---

## 场景 3：`done()` —— 等待整批结束（不含超时任务） <!-- U-27 -->

`done()` 返回的 Promise 在「队列清空且 `active == 0`」时 resolve；已经超时的任务不计入 `active`，所以即使它还在后台运行，`done()` 也不会等它。

为了演示排队，下面用 `batch: 1`（`batch: 1` 时任务2、任务3 才排队）：

```javascript
const task = new Mcall({ batch: 1, maxWait: 1000 });

task.done().then(() => console.log('End'));
task(() => new Promise(r => setTimeout(r, 2000))); // 任务1 超时
task(() => new Promise(r => setTimeout(r, 500)));  // 任务2 正常
task(() => console.log('任务3'));                   // 排队

// t=0: 任务1 开始，arm 1000ms 超时
// t=1000: 任务1 超时，active=0，任务2 开始（500ms 完成）
// t=1500: 任务2 settle，active=0，任务3 开始（同步完成）
// t≈1500: 任务3 settle，队列空且 active=0 → end → 'End'
// t=2000: 任务1 才 settle，结果丢弃
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task 调度器
  participant P as done() Promise
  participant F1 as 任务1（超时慢）
  participant F2 as 任务2
  participant F3 as 任务3

  C->>T: done()
  Note over P: 挂起等待 end

  C->>T: run(fn1)
  T->>F1: active=1，arm 1000ms 超时
  C->>T: run(fn2)（任务2 排队）
  C->>T: run(fn3)（任务3 排队）

  Note over T: t=1000 超时，fn1 移出 active
  T->>F2: 执行 fn2（500ms）
  F2-->>T: t=1500 settle
  T->>F3: 执行 fn3（同步）
  F3-->>T: 立即 settle
  T->>T: 队列空 active=0 → end
  T->>P: resolve(task)

  Note over F1: t=2000 才 settle，结果丢弃
```

结论：`done()` 等的是“队列空 + 所有未被超时的 active 完成”；超时任务不影响结束，但后台仍在运行。

---

## 场景 4：错误处理 —— 单任务失败不停止队列 <!-- U-28 -->

某个任务 throw/reject 时，错误被捕获（若监听了 `onError`），不影响后续任务调度。每次队列清空且 `active == 0` 时派发一次 `end`，`end.errors` 记该次收尾前捕获的错误（按收尾顺序）；分属不同批次的错误各自汇总。

```javascript
const task = new Mcall({
  batch: 2,
  onError: e => console.error('捕获:', e.error),
  onEnd: e => console.log('End errors:', e.errors),
});

task(() => { throw new Error('同步boom'); });
task(() => Promise.reject(new Error('异步boom')));
task(() => console.log('正常任务'));
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task 调度器
  participant F1 as 任务1（同步throw）
  participant F2 as 任务2（异步reject）
  participant F3 as 任务3（正常）
  participant E as onError

  C->>T: run(fn1)
  T->>F1: active=1，执行 fn1
  F1-->>T: throw Error('同步boom')
  T->>E: error({error: 同步boom}) 实时捕获
  T->>T: active=0；队列空 → end#1(errors=[同步boom])
  C->>T: run(fn2)
  T->>F2: active=1，立即执行 fn2（异步）
  C->>T: run(fn3)（立即执行）
  T->>F3: active=2，执行 fn3（同步）
  F3-->>T: 同步完成，active=1
  F2-->>T: reject Error('异步boom')
  T->>E: error({error: 异步boom})
  T->>T: active=0，队列空 → end#2(errors=[异步boom])
```

如果**未注册 `onError`**：

- 同步 throw：在 `end` 派发之后异步抛出（Node 中为 `uncaughtException`）。
- 异步 reject：同样在 `end` 后异步抛出（Node 中为 `uncaughtException`）；非 batch 才走 `unhandledRejection`。
- 多个错误：同一批次（同一次 `end` 前）多条错误 → 在 `end` 后异步抛出 `AggregateError`（单条则抛原始错误）；分属不同批次则各自抛出。

```javascript
const task = new Mcall({ batch: 2 }); // 没有 onError
try {
  task(() => { throw new Error('boom'); });
} catch (e) {
  // 这里不会捕获，因为同步 throw 会被 mcall 捕获并在收尾后抛出
}
// 需要 await task.done() 后通过 end.errors 或全局错误处理
```

结论：错误不会中断队列；`onError` 是推荐的实时捕获方式；`end.errors` 提供事后汇总。

---

## 场景 5：`pause()` / `resume()` —— 暂停调度但运行中任务继续 <!-- U-29 -->

`pause()` 停止调度新任务（已入队的 pending 保留），正在运行的任务继续执行；`pause('block')` 额外忽略后续入队（返回 `false`，无事件）。`resume()` 重新开始调度。

```javascript
const task = new Mcall({ batch: 2 });

task(() => console.log('任务A')); // 立即执行
task(() => console.log('任务B')); // 立即执行（batch=2）
task(() => console.log('任务C')); // 排队

task.pause();                      // 暂停调度，任务C 继续等待
task(() => console.log('任务D')); // 普通 pause() 仍接受入队；pause('block') 才忽略入队
task.resume();                    // 恢复调度，当 active 减到 <2 时从队列取出

task.pause('block');              // 暂停 + 忽略入队
task(() => console.log('不会执行')); // 返回 false，无任何事件
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task 调度器
  participant F1 as 任务A
  participant F2 as 任务B
  participant F3 as 任务C
  participant F4 as 任务D

  C->>T: run(fnA)
  T->>F1: active=1 执行
  C->>T: run(fnB)
  T->>F2: active=2 执行
  C->>T: run(fnC)
  Note over T: active=2 满，fnC 排队

  C->>T: pause()
  Note over T: 暂停调度；running 继续

  C->>T: run(fnD)
  Note over T: 非 block，fnD 正常入队，排队

  C->>T: resume()
  Note over T: 恢复调度

  F1-->>T: settle
  T->>F3: active<2，取出 fnC 执行
  F2-->>T: settle
  T->>F4: active<2，取出 fnD 执行
```

注意：`batch` 单任务超时计时器**不受 pause 影响**，照常到期记 `MCALL_TIMEOUT` 并释放槽位。`pause` 期间如果有任务超时，槽位释放，但由于暂停调度，队列不会取出下一个，直到 `resume()`。

---

## 场景 6：`clear()` / `cancel()` —— 清队与取消 <!-- U-30 -->

`clear()` 清空 pending 队列（运行中任务继续），逐条派发 `drop(cleared)`；当队列空且 `active == 0` 时派发 `end`。

```javascript
const task = new Mcall({ batch: 1 });

task(() => new Promise(r => setTimeout(r, 1000))); // 任务1 运行中
task(() => console.log('任务2'));
task(() => console.log('任务3'));
task.clear(); // 清空 pending（任务2、3 drop(cleared)），任务1 继续
// 任务1 settle 后 active=0，队列空 → end
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task 调度器
  participant F1 as 任务1（运行中）

  C->>T: run(fn1)
  T->>F1: active=1 执行
  C->>T: run(fn2)（排队）
  C->>T: run(fn3)（排队）

  C->>T: clear()
  T->>T: drop(fn2, cleared)
  T->>T: drop(fn3, cleared)
  Note over T: pending 空；fn1 仍在运行

  F1-->>T: settle
  T->>T: active=0 且队列空 → end
```

`cancel(fn, arg)` 取消**所有** `fn + arg` 同一引用匹配的 pending 条目（不影响运行中任务），逐条 `drop(cancelled)`。

```javascript
const task = new Mcall({ batch: 2 });
const fnA = () => console.log('A');
const arg = { id: 1 };

task(fnA, arg);          // 立即执行（假设 batch 2，active=1）
task(fnA, arg);          // 立即执行（active=2）
task(fnA, arg);          // 排队（active=2满）
task.cancel(fnA, arg);   // 取消排队的那个，drop(cancelled)
// 运行中的两个不受影响
```

结论：`clear()` 只清 pending，不打断 running；`cancel()` 更精细地按引用匹配 pending。

---

## 场景 7：`set({ batch, maxWait })` —— 立即生效、不 flush、无 end <!-- U-31 -->

`batch` 模式下 `set()` 不像其它模式会先 flush 并派发 `end`。它**立即切换新参数**，只有效于后续新任务调度：已运行任务的超时计时器不重设、已占槽位不回收，新 `batch` 值从下一次调度起生效。

```javascript
const task = new Mcall({ batch: 2, maxWait: 10_000 });

task(() => new Promise(r => setTimeout(r, 2000))); // 任务1 开始，maxWait 10s
task(() => new Promise(r => setTimeout(r, 2000))); // 任务2 开始
task(() => console.log('任务3'));                 // 排队

task.set({ batch: 1, maxWait: 100 });             // 立即生效！无 flush、无 end
// 任务3 仍然排队，等 active 减少到 <1 才会执行；新 batch=1 不会回收已占的两个槽位
// 已运行任务1、2 的超时计时器仍按原 maxWait=10s 计时，不会重设
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task 调度器
  participant F1 as 任务1
  participant F2 as 任务2
  participant F3 as 任务3

  C->>T: run(fn1) → 立即执行 active=1（maxWait=10s）
  C->>T: run(fn2) → 立即执行 active=2
  C->>T: run(fn3) → 排队

  C->>T: set({batch:1, maxWait:100})
  Note over T: 参数立即切换；无 flush、无 end

  Note over T: 现有 active=2，大于新 batch=1，但已占槽位不回收
  Note over T: 已运行任务的超时计时器仍按旧 maxWait=10s 继续

  F1-->>T: 2000ms settle
  F2-->>T: 2000ms settle
  Note over T: active 降到 0（<1），才从队列取出 fn3
  T->>F3: 执行 fn3（此时 batch=1，满足）
```

结论：`set()` 在 batch 中是“实时改配置”，不介入正在运行的批次。

---

## 场景 8：重入限制与 `next()` <!-- U-32 -->

事件回调中不能直接调用 `run/exec/clear/cancel/close/pause/resume/set`，否则抛 `MCALL_REENTRANT`。需要重入（比如在 `onEnd` 中继续添加任务）时，使用 `task.next()`。

```javascript
const task = new Mcall({ batch: 2, onEnd: () => {
  // 不能直接 task(...)，会抛 MCALL_REENTRANT
  task.next(() => console.log('新任务')); // 微任务入队，安全
}});

task(() => console.log('第一批任务'));
// end 后通过 next 添加新任务，会开启新一轮调度
```

```mermaid
sequenceDiagram
  participant T as task 调度器
  participant E as onEnd 回调

  T->>T: 第一批任务全部 settle，队列空 active=0
  T->>E: end 事件
  E->>T: task.next(fnNew)（微任务入队）
  Note over T: 当前回调结束后，微任务执行 run(fnNew)
  T->>T: 新任务入队，开始新一轮调度
```

在 `close` 事件回调中，实例已 closed，此时仅 `isClosed()` / `close()` 可用，包括 `next()` 也会抛错。已入队但执行前 closed 的 `next()` 微任务会被静默丢弃。

---

## batch 模式边界速查 <!-- U-33 -->

### batch 操作后果表 <!-- U-34 -->

| 操作 | 清 pending | 停止运行中任务 | 影响超时计时器 | end |
|---|---|---|---|---|
| `run` 成功 | 否（有空槽时立即调度；无空槽时追加队列） | 否 | 新任务开始时 arm | 否，直到队列空+active=0 |
| `onRun` false | 否 | 否 | 否 | 否 |
| `pause()` | 否 | 否（继续） | 不受影响 | 否（直到条件满足） |
| `pause('block')` | 否 | 否 | 不受影响 | 否 |
| `resume()` | 否 | 否 | 不受影响 | 条件满足时 |
| `clear()` | 是（逐条 drop(cleared)） | 否 | 不受影响 | 队列空且 active=0 时 |
| `cancel()` 命中 | 是（逐条 drop(cancelled)） | 否 | 不受影响 | 可能触发 end |
| `set()` | 否（不 flush） | 否 | 已运行不重设 | 否 |
| `close()` | 是（逐条 drop(closed)） | 否（但停止全部计时器，后续结果丢弃） | 停止 | 强制立即 |
| 任务 settle | 否 | 是（active-1，可能取出下一个） | 完成任务取消其超时 | 可能触发 |
| 任务超时 | 否（该任务移出 active，释放槽位） | 否（函数仍在运行） | 该任务超时已触发 | 可能触发（end 不等它） |

### 常见误用与正确姿势 <!-- U-35 -->

| 误用 | 现象 | 正确姿势 |
|---|---|---|
| 认为超时会终止函数 | 后台任务继续占用资源，真实并发超 batch | 在 `onError` 中判断 `MCALL_TIMEOUT` 并 abort 自己的 `AbortController` |
| 在 `onEnd` 中直接 `task(...)` | 抛 `MCALL_REENTRANT` | 用 `task.next(...)` |
| 在 `close` 回调中用 `next()` | 抛错（已 closed） | 只在 `close` 回调中调用 `isClosed()`/`close()` |
| 想用 `exec()` 手动执行某个排队任务 | batch 下 `exec()` 抛错 | 没有这个能力；只能调整 batch 或等待 |
| 期待 `set()` 也派发 `end` | batch 下无 end | batch 的结束只由队列+active 决定 |
| 忽略超时异步的函数后果 | 内存泄漏、副作用重复 | 超时后应自行 abort 或清理 |
| 使用 `leading: true` 配置 batch | 构造时抛 `MCALL_INVALID_OPTION` | batch 不支持 leading |

### `done()` 与 `end.errors` 惯用法 <!-- U-36 -->

```javascript
let errors;
const task = new Mcall({
  batch: 3,
  onEnd: e => { errors = e.errors; },
});
urls.forEach(u => task(() => fetch(u)));
await task.done();
if (errors?.length) console.error('部分任务失败', errors);
```

`done()` 永不 reject；错误通过 `onError` 实时捕获或 `end.errors` 事后汇总。对于超时任务，请按场景 2 自行 abort，否则函数可能在 `done()` resolve 后仍然运行。