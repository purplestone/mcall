# mcall

轻量级函数调用管理工具：**防抖（Debounce：delay / num）、节流（Throttle：gap）、并发限流（Batch）、手动触发（Wait）**。

## 安装

```bash
npm install mcall
```

## 运行环境

Node、浏览器与 Web Worker 等全部 JS 运行时均支持。`close()` 中的 `unref` 是 Node 专有优化，其他运行时没有该 API 时直接跳过，不影响计时器释放与行为一致性。

## 快速开始

```javascript
import Mcall from 'mcall';

const task = new Mcall();          // 默认 delay 防抖
// const task = Mcall();           // 工厂写法等价

task.run(() => console.log('任务1'));
task(() => console.log('任务2')); // 可调用实例（typeof task === 'function'、task instanceof Mcall），等价于 task.run(fn)；序列化 / 当普通对象传递不保留方法

// t=0 任务1 被替换 → drop(replaced-run)；300ms 后只输出「任务2」
```

## 五种模式

| 模式 | 语义 | 默认窗口 | leading 默认 | maxWait 默认 | 默认执行条数 | maxWait 默认含义 |
|---|---|---|---|---|---|---|
| `delay` | 时间防抖 | 300ms | false | 2000ms | 最后一条 | 开窗时起算（首次成功入队），到 `delay + maxWait` 截止 |
| `num` | 计数防抖 | 由计数达标 | false | 2000ms | 最后一条 | 每次成功入队重置，到 `maxWait` 截止 |
| `gap` | 节流 | 200ms | true | 不支持 | 首条 + 每周期最后一条 | 不支持（传入报错） |
| `batch` | 并发限流 | 无 | 不支持 | Infinity | 全部 | 单任务超时 |
| `wait` | 手动触发 | 由 `exec('end')` 手动关窗 | false | Infinity | 最后一条 | 每次成功入队重置，到 `maxWait` 截止 |

  - `num` / `wait` 的 `maxWait` 起算点由 `opt.cycle` 决定，取值与不适用模式见「术语表」。
  - `leading: true` 时首条立即执行，故一个周期内可能执行首条 + 末条。

高级使用手册：
- [Delay](./docs/usage-delay.md)
- [Num](./docs/usage-num.md)
- [Gap](./docs/usage-gap.md)
- [Batch](./docs/usage-batch.md)
- [Wait](./docs/usage-wait.md)

## 创建参数

```ts
const task = new Mcall({
  type?,          // 'delay' | 'num' | 'gap' | 'batch' | 'wait'
  delay?,         // > 0
  num?,           // 正整数
  gap?,           // > 0（省略 = 200）
  batch?,         // 正整数
  wait?,          // wait 模式主参数：等价 maxWait（>= 0 或 Infinity；省略 = Infinity）
  maxWait?,       // >= 0 或 Infinity；0/Infinity = 关闭
  leading?,       // 首次调用是否立即执行
  opt?: {         // 高级配置项
    pending?      // 'replace'(默认) | 'save'；batch 下不生效
    cycle?        // 'run'(默认) | 'open'；仅 num / wait 生效，其余模式静默忽略
  },
  onRun?, onExec?, onExecAfter?, onExecDone?, onDrop?, onEnd?, onError?, onClose?
});
```

不写 `type` 会按参数自动推断，冲突组合直接报错：

| 传入组合 | 推断结果 |
|---|---|
| `{delay}` / `{}` / 仅通用选项（如 `{maxWait}` / `leading` / 监听器） | delay 模式 |
| `{num}` / `{gap}` / `{batch}` | 对应模式 |
| `{wait: <时长>}` | wait 模式，`maxWait = wait`（`{type:'wait'}` 等价纯手动，`maxWait = Infinity`） |
| `{delay, gap}` | delay 模式，`maxWait = gap` |
| `{num, delay}` | num 模式，`maxWait = delay` |
| `{batch, delay}` | batch 模式，`maxWait = delay` |
| 其它多主参数组合 | 报错 |

`wait` 与 `maxWait` 同时出现、或与其它主参数组合 → 报错。

## 实例方法

| 方法 | 说明 | 返回 |
|---|---|---|
| `task(fn: Function, arg?)` / `task.run(fn, arg?)` | 入队添加执行函数 | `boolean` |
| `task.exec(endOpt?: 'end' \| { type: 'end' })` | 手动触发；`'end'` / `{type:'end'}` 关窗（对象/字符串等价；paused 下记录结束意图，resume 时兑现）；batch 抛错 | 事件 / `undefined` / `'paused'` / `false` |
| `task.done()` | 下一次 `end` 派发时 resolve 的 Promise（永不 reject） | `Promise<this>` |
| `task.pause(mode?: 'block' \| { type: 'block' })` | 暂停触发；`'block'` 同时忽略入队（对象/字符串等价） | `this` |
| `task.resume()` | 走一次 exec 结算并恢复（无窗口且保留 pending → 先开窗起算计时；已到期或已记录结束意图 → 关窗） | `this` |
| `task.isPaused()` | 是否暂停 | `boolean` |
| `task.next(fn, arg?)` | 微任务入队（`run` 语义），事件回调中安全重入 | `this` |
| `task.cancel(fn, arg?)` | 取消**所有** `fn + arg` 同一引用匹配的待执行条目（逐条 `drop(cancelled)`） | `boolean` |
| `task.clear()` | 清空待执行 + 重置计时计数，关窗派发 `end` | `this` |
| `task.set(opt)` | 先校验新参数（非法即抛、不 flush），再按旧参数 flush 并派发 `end`，最后应用新参数（不能改 `type`） | `this` |
| `task.close()` | 销毁实例（幂等，不等待运行中任务） | `this` |
| `task.isClosed()` | 是否已销毁 | `boolean` |
| `task.size()` | 保留的条目数（= `stats().pending`；不含运行中，不保证全部执行） | `number` |
| `task.on(name, cb)` / `task.off(name, cb)` | 事件监听 | `this` |
| `task.stats()` | 运行状态（只读） | `McallStats` |

```ts
type McallStats = {
  mode: McallMode;
  paused: boolean;        // 是否处于暂停状态
  closed: boolean;        // 是否已销毁
  windowOpen: boolean;    // 窗口是否开启
  pending: number;        // 保留的待执行条目数（不含运行中）
  active: number;         // 已调用未 settle 的任务数
};
```

销毁后仅 `isClosed()`、`close()` 可用，其余方法抛错。

## 事件

| 事件 | 时机 | 特殊能力 |
|---|---|---|
| `run` | 入队前 | 返回 `false` 拦截入队：不入队、不计 num、派发 `drop(result: 'false-run')`，仍算一次消费 |
| `exec` | 调用 fn 前 | 返回值决定执行哪条：`false` 拦截（全部 `drop(result: 'false-exec')`）；`number` 指定序号；`[fn, arg?]` 整体替换；`[null \| undefined, arg]` 只换 arg；**最后一个有效返回值生效** |
| `execAfter` | fn 返回后立即（不等异步） | 同步 throw 时带 `error` |
| `execDone` | 同步返回 / 同步抛错后，或异步 settle 后 | — |
| `drop` | 待执行内容被丢弃 | `result: replaced-run / replaced-exec / cleared / cancelled / closed / false-exec / false-run` |
| `end` | 周期结束且 `active == 0` | `errors?: unknown[]`（无错误时不带该键）；`close()` 例外：不等待 settle，强制 `end` |
| `error` | fn throw / reject；库内部诊断（事件回调抛错 / 非法 exec 返回值 / 只读字段 TypeError） | 未注册 `error` 监听则上报：fn 错误收尾后抛出（同步 throw 抛出；异步 reject 走 `unhandledRejection`；batch 在 end 后异步抛出）；内部诊断经 `console.error` |
| `close` | 实例销毁 | — |

- 事件回调中**不能直接调用** `run/exec/clear/cancel/close/pause/resume/set`，会抛错；需要重入请用 `task.next()`。**`close` 事件回调例外**：派发前已置 closed，此时仅 `isClosed()` / `close()` 可用（其余方法抛错）。
- `save` 下 `exec` 是唯一决策点：监听可返回 `false`（拦截，全部 `drop(result: 'false-exec')`）/ `number`（序号）/ `[fn, arg?]`（整体替换）/ `[null | undefined, arg]`（只换 arg）；无有效返回值则执行最后一条。
- 默认 `task.run() * N; await task.done(); task.close();` 事件顺序： run → drop * (N-1) → exec → execAfter → execDone → end → close。`Mcall({opt:{pending:'save'}})` 事件顺序：run → exec → drop * (N-1) → execAfter → execDone → end → close。

### 事件对象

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

`exec` 的 `pending` 为条目级拷贝（不含内部字段），仅当 `opt.pending:'save'` 且存在 exec 监听时提供；与 `type` / `result` 同为只读字段，严格模式写入抛 `TypeError`。

## 常用示例

### `delay` 时间防抖

```javascript
const task = new Mcall({ delay: 300, maxWait: 0 });  // 关闭兜底

task(() => console.log('A'));                       // t=0
setTimeout(() => task(() => console.log('B')), 100);
setTimeout(() => task(() => console.log('C')), 200);
// t≈500 执行 C；A、B 各触发一次 drop(replaced-run)
```

默认 `maxWait: 2000` 时，硬截止 = 首次 run + `delay + maxWait` = 2300ms，到点强制执行最后一条。

```javascript
const task = new Mcall({ delay: 300, leading: true });

task(() => console.log('L0'));                       // t=0 立即执行 L0
setTimeout(() => task(() => console.log('L1')), 100); // t=100 入队 L1；t≈400 执行并关窗
```

### `num` 计数防抖

```javascript
const task = new Mcall({ num: 2 });

task(() => console.log('第一次'));   // 计数 1
task(() => console.log('第二次'));   // 计数达成，立即执行「第二次」并结束周期
task(() => console.log('第三次'));   // 新周期，计数 1
task.exec();                        // 提前执行「第三次」，计数清零、窗口继续
```

`{ delay: 4000, num: 2 }` 表示计数防抖 + 4 秒兜底。

### `gap` 节流

```javascript
const task = new Mcall({ gap: 300 });

task(() => console.log('1'));  // t=0 立即执行
task(() => console.log('2'));  // 被 3 替换，drop(replaced-run)
task(() => console.log('3'));  // t≈300 执行
```

每一个周期关窗且有消费，派发 end。

### `batch` 并发限流

```javascript
const task = new Mcall({ batch: 2, onEnd: () => console.log('End') });
const job = (ms, tag) => () => new Promise(r => setTimeout(() => r(console.log(tag)), ms));

task(job(1000, '第一次'));
task(job(1000, '第二次'));
task(job(1500, '第三次'));

// t≈1000：第一次、第二次
// t≈2500：第三次 → End
```

`batch` 下 `exec()` 抛错。

单任务失败不影响队列继续。`await task.done()` 等整批结束（已超时任务不计入）。

> ⚠️ `maxWait` 超时**只释放调度槽位、忽略后续结果，不会终止函数**，真实并发可能超过 `batch`。需要止损请在 `onError` 中判断 `error.code === 'MCALL_TIMEOUT'`，abort 你自己持有的 `AbortController`。

```javascript
const task = new Mcall({ batch: 3 });
urls.forEach(u => task(() => fetch(u)));
await task.done();            // 全部 settle 后 resolve
```

### `wait` 手动触发

```javascript
const task = new Mcall({ type: 'wait' });
// 等价写法：new Mcall({ wait: 0 })（关闭兜底）
// new Mcall({ wait: 5000 })：开窗后 5s 到期；默认 opt.cycle:'run'，后续每次 run 重置 5s（exec() 不重置）：有 pending 执行末条并关窗，无 pending 直接关窗派发 end
// new Mcall({ wait: 5000, opt: { cycle: 'open' } })：一次性计时，后续 run 不重置

task(() => console.log('任务1'));
task(() => console.log('任务2')); // 任务1 被替换 → drop(replaced-run)
task.exec();                  // 执行「任务2」，窗口继续
// await task.done();            // ⚠️ 不会结束
task.exec({ type: 'end' });   // 关窗并派发 end（无 pending）；异步任务 settle 后 done() 才 resolve
```

### 暂停与恢复、清空、取消、销毁

```javascript
// running：清空与取消
const task = new Mcall({ delay: 300 });
const fn = () => console.log('A');

task(fn);
task.cancel(fn);              // fn 与 arg 必须同一引用（===）；命中多条时全部取消；取消属于消费，不影响窗口计时
task(() => console.log('A'));
task.clear();                 // drop(cleared) → 关窗 → end（空闲实例同样派发 end）

// paused：只记录意图，resume() 时兑现
const paused = new Mcall({ delay: 300 });
paused(() => console.log('A'));
paused.pause();               // 暂停：已 arm 的计时器保留，到期只记录结束意图，不消费
paused(() => console.log('B')); // 替换旧 pending → drop(replaced-run)；暂停期间不重置计时
paused.resume();              // 已到期或已记录结束意图 → 执行 B 并关窗；未到期且无结束意图 → 执行 B，窗口继续、等原计时器（不重新计时）
paused.pause('block');        // 暂停 + 完全忽略入队（等价 pause({ type: 'block' })，无任何事件）
paused.clear();               // 记录意图；resume() 时兑现（清 pending → 关窗 → end）
paused.resume();
paused.close();               // 穿透 pause：drop(closed) → end → close（不等待运行中任务）
```

## 术语表

| 术语 | 定义 |
|---|---|
| 窗口 / 周期 | 首次开窗到关窗之间的区间（`paused` 下入队不开窗）；`batch` 无窗口，以「队列 + 运行中」衡量，队列清空且 `active == 0` 时结束（不称关窗）。 |
| 开窗 | 当前周期第一次成功入队时开启；`paused` 下入队不开窗，`resume()` 时才开窗并起算计时。 |
| 关窗 | 结束当前周期：计时到期、计数达标、`maxWait` 兜底，或显式指令 `exec('end')` / `clear()` / `set()` / `close()`。 |
| 消费 | 待执行内容被处理即为一次消费：被执行、被替换（`replaced-run` / `replaced-exec`）、被取消、被清空、被关闭、被拦截（`false-exec`）；`onRun` 拦截的 run 同样算一次消费（`false-run`）。 |
| end | 关窗时**窗内有消费**才派发；显式指令（`exec('end')` / `clear()` / `set()` / `close()`）按必达路径派发，空闲实例同样派发；paused 下 `exec('end')` / `clear()` / `set()` 记录意图，resume 时兑现（`close()` 穿透）；`batch` 不称关窗，队列清空且 `active == 0` 时结束并派发 `end`。 |
| pending | 保留的待执行条目；`opt.pending:'replace'` 下 0/1（latest-wins 覆盖），`'save'` 下 0..N（追加，exec 时只执行一条）。 |
| active | 已调用 fn 但尚未 settle 的数量。 |
| 兜底 | `maxWait` 到期强制执行；起算点由 `opt.cycle` 决定（`num` / `wait`），`delay` 为开窗后 `delay + maxWait`。 |
| cycle | `opt.cycle`：`num` / `wait` 的 `maxWait` 起算锚点。`'run'`（默认）= 每次成功入队重置；`'open'` = 开窗时起算，后续 `run` 不重置；`delay` / `gap` / `batch` 下不生效且不报错（非法值仍报错）。 |
| settle | fn 同步返回 / 异步 resolve 或 reject。 |

## 核心规则

1. **latest-wins**：除 `batch` 外，一个窗口内只执行一条 pending（默认最后一条）。
2. **窗口与 end**：首次成功入队开窗（`paused` 下入队不开窗）；关窗时窗内有消费 → 派发 `end`，`done()` 随之 resolve。**异步任务未 settle 时 `end` 延后**（`close()` 与 `batch` 单任务超时例外）。`batch` 无窗口：队列清空且 `active == 0` 时结束并派发 `end`。
3. **maxWait 兜底**：`num` / `wait` 按 `opt.cycle` 起算（默认 `run`：每次成功入队重置；`open`：开窗起算），`delay` 为开窗后 `delay + maxWait` 硬截止；`0` 或 `Infinity` 表示关闭兜底。
4. **`exec()` 只消费、不关窗**：结束周期需 `exec('end')`、`clear()`、`set()`、`close()` 或计时到期、计数达标。`batch` 例外：`exec()` 抛错、`set()` 不 flush、`maxWait` 到期只释放槽位；队列清空且 `active == 0` 时结束。

## 注意事项

- `delay` / `gap` **作为模式参数**必须 > 0。
- `exec()` 只消费 pending，**不关窗**；需要结束周期请用 `exec({ type: 'end' })`。
- `exec('end')` 在空周期也会派发 `end`（显式结束）；paused 下记录结束意图，resume 时兑现（`close()` 穿透）；但有异步任务在跑时须等 settle。
- `exec` 事件返回 `false` 拦截执行：全部待执行丢弃（`drop(result: 'false-exec')`），计数按一次消费处理（num 清零）、窗口照常推进；返回 `number` / `[fn, arg?]` 时执行指定条目，其余 `drop(result: 'replaced-exec')`。
- `cancel()` 不影响窗口计时；`arg` 省略等价于 `undefined`，不是通配符；取消属于消费。
- `set()` 会先按旧参数 exec({type:'end'}) 并派发 `end`（**空闲实例同样派发**），新参数下一周期生效；paused 下只记录意图，resume 时兑现。batch 无窗口：`set()` 立即生效，不 flush、不派发 `end`。
- `pause()` 不会中断已在执行的异步函数；paused 下入队**不开窗**，暂停期间**窗口计时**到期只记录结束意图（`batch` 运行中任务的超时计时器不受影响，照常到期记 `MCALL_TIMEOUT`）；`resume()` 时若保留 pending 且此前无窗口，则开窗并起算计时（此前无计时器，不属重新计时）。
- `close()` **不中断、也不等待**运行中任务：立即关窗（`active` 未 settle 也强制 `end`）→ 派发 `end` → `close`，其后续结果与错误静默丢弃，并释放计时器（不阻止 Node 进程退出）。
- `opt.cycle` 只影响 `num` / `wait` 的 `maxWait` 起算：`'run'`（默认）每次成功入队重置，`'open'` 开窗起算、后续 `run` 不重置；`delay` / `gap` / `batch` 传入不生效且不报错（非法值仍报 `MCALL_INVALID_OPTION`）；用 `set()` 修改时先按旧参数 flush，从下一周期生效。
- `onDrop` 在大批量丢弃时开销较大，按需监听。
- 注册 `error` 监听（`onError` 或 `task.on('error', …)`）后，库不再向 `console.error` 输出内部诊断：事件回调抛错、非法 `exec` 返回值、只读字段写入的 `TypeError` 改为派发 `error` 事件，且不计入 `end.errors`；未注册时经 `console.error` 异步上报。
- 执行函数按 `fn(arg)` 直接调用，不绑定 `this`：严格模式函数中 `this` 为 `undefined`，非严格模式函数中为 `globalThis`（语言行为，库不干预）；返回 Promise / thenable 视为异步。
- `save` 下 `size()` / `stats().pending` 报保留条目数（可能大于 1）；exec 结算只执行一条，其余按是否有监听决定 `drop(replaced-exec)` / `drop(replaced-run)`。
- `onRun` 只拦入队，不是准入边界：`[fn, arg]` 注入不经过 `run` / `onRun`，不计 num 入队数。
- `resume()` 走一次 exec 结算（派发 `exec` 事件、可被监听决定），再按结束意图关窗。
- `done()` 等的是下一次 `end`：空闲实例上先 `const p = task.done()`，再 `exec('end')` / `clear()` / `set({})` 收尾，最后 `await p`；顺序反了会一直挂起。
- 方法入参非法（`pause` 非 `'block'` / `{type:'block'}`、`exec` 非 `'end'` / `{type:'end'}`、`run` 非函数、`on` / `off` 未知事件名）一律抛 `McallError`（`code = 'MCALL_INVALID_OPTION'`）；`on` 不去重（同一回调注册两次即派发两次）；`off` 未注册的回调静默。

## 导出与类型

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

// 事件对象按 type 派生：McallEventMap[K] 即 K 事件的字段形状
type McallEventMap = { [K in McallEvent['type']]: Extract<McallEvent, { type: K }> };

type McallOptions = {
  type?: McallMode;
  delay?: number; num?: number; gap?: number; batch?: number; wait?: number;
  maxWait?: number;                          // >= 0 或 Infinity；0 / Infinity = 关闭
  leading?: boolean;
  opt?: {
    pending?: 'replace' | 'save';            // batch 下不生效
    cycle?: 'run' | 'open';                  // 仅 num / wait；其余模式静默忽略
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

| `error.code` | 触发场景 |
|---|---|
| `MCALL_INVALID_OPTION` | 参数非法 / 未知 key / 冲突组合 |
| `MCALL_TIMEOUT` | batch 单任务超时 |
| `MCALL_BATCH_EXEC_UNSUPPORTED` | batch 模式调用 `exec()` |
| `MCALL_REENTRANT` | 事件回调中直接调用受限方法 |

判断错误**以 `code` 为主、`instanceof` 为辅**（规避双包实例不一致）；mcall 自身产生的错误（`MCALL_INVALID_OPTION` / `MCALL_TIMEOUT` / `MCALL_BATCH_EXEC_UNSUPPORTED` / `MCALL_REENTRANT`）均为 `McallError`；执行函数抛出的错误原样透传，不做包装。


## 许可证

MIT
