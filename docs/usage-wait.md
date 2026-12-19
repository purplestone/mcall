# `wait` 模式使用说明

```js
import Mcall from 'mcall';
const task = new Mcall({ type: 'wait' });
```

`wait` 是手动触发：不靠时间、也不靠计数自动执行，只有你调用 `exec()` 才消费；窗口靠 `exec('end')` / `clear()` / `set()` / `close()` 关闭。可选一个兜底时间（默认每次 `run` 重置）。

## 先记住 wait 模式核心规则 <!-- U-61 -->

- 默认 `maxWait = Infinity`（关闭兜底），`leading = false`，一个窗口只执行最后一条。
- `{ type: 'wait' }` 等价纯手动；`{ wait: X }` 是 `maxWait = X` 的简写（`{ type: 'wait', wait: 1000 }` 亦合法）。
- `wait` 与 `maxWait` 同时出现 → 报错；`wait` 与其它主参数组合 → 报错。
- 兜底默认 `opt.cycle:'run'`：每次成功入队重置（`exec()` 不重置）；`'open'` 时开窗一次性起算、后续 `run` 不重置；到期有 pending 执行最后一条并关窗，无 pending 直接关窗派发 `end`。
- `exec()` 只消费 pending、不关窗；`exec('end')` 消费并关窗。
- 纯手动模式下 `done()` 会一直挂起，直到显式结束——先挂 `done()`，再触发 `exec('end')`。

## 场景 1：纯手动触发 <!-- U-62 -->

```js
const task = new Mcall({ type: 'wait' });

task(() => console.log('任务1'));
task(() => console.log('任务2')); // 任务1 被替换 → drop(replaced-run)

task.exec();                    // 执行「任务2」；窗口继续
task.exec({ type: 'end' });     // 关窗并派发 end（此时无 pending）
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task
  participant F as 执行函数

  C->>T: run(fn1)
  C->>T: run(fn2)（替换 fn1）
  T->>T: drop(replaced-run, fn1)
  C->>T: exec()
  T->>F: call fn2
  F->>F: 执行任务2
  T->>T: 不关窗（exec 只消费）
  C->>T: exec({type:'end'})
  T->>T: 关窗 → end
```

边界：`exec()` 无 pending 时 no-op，返回 `undefined`，不派发任何事件。

## 场景 2：`{ wait: 5000 }` 兜底（默认每次 run 重置） <!-- U-63 -->

```js
const task = new Mcall({ wait: 5000 }); // 等价 { type: 'wait', maxWait: 5000 }，cycle 默认 'run'

task(() => console.log('A')); // t=0 开窗并起算 5s
setTimeout(() => task(() => console.log('B')), 1000); // t=1000 替换为 B，兜底重置到 6s
// t≈6000 到期：有 pending → 执行 B 并关窗 → end

const once = new Mcall({ wait: 5000, opt: { cycle: 'open' } }); // 一次性：开窗后 5s 到期，后续 run 不重置
// once(A) t=0 开窗并起算 5s；once(B) t=1000 不重置；t≈5000 到期执行 B 并关窗 → end
```

边界：到期前若已经 `exec()` 消费干净，到期时无 pending → 直接关窗派发 `end`（空闲也派发）。

## 场景 3：`leading: true` 首条立即执行 <!-- U-64 -->

```js
const task = new Mcall({ type: 'wait', leading: true });

task(() => console.log('L0')); // 立即执行 L0（开窗、不关窗）
task(() => console.log('L1')); // 入队 L1
task.exec();                   // 执行 L1
task.exec('end');              // 关窗
```

结论：`leading` 只影响首条是否立即消费，不改变「靠 `exec()` 推进」的心智模型。

## 场景 4：`save` 多条 pending + `exec` 监听决定 <!-- U-65 -->

```js
const task = new Mcall({
  type: 'wait',
  opt: { pending: 'save' },
  onExec: () => 1, // 执行索引 1 的那条
});

task(() => console.log('A'));
task(() => console.log('B'));
task(() => console.log('C')); // pending = [A, B, C]
task.exec();                  // 执行 B；A、C → drop(replaced-exec)
task.exec('end');
```

## 场景 5：`pause()` / `resume()` <!-- U-66 -->

```js
const task = new Mcall({ type: 'wait' });

task(() => console.log('A')); // t=0 入队（开窗）
task.pause();
task(() => console.log('B')); // paused 下入队：不开窗、不 arm、不 reset
task.resume();                // 走一次 exec 结算 → 执行 B；无 shouldEnd → 窗口继续
task.exec('end');             // 关窗
```

边界：

- paused 下 `exec('end')` 返回 `'paused'` 并记 `shouldEnd`，不关窗；`resume()` 时兑现。
- `resume()` 时若此前从未开窗且保留 pending，则开窗并起算（起点 = resume 时刻）；有限 `maxWait` 从此刻开始计时。

## 场景 6：参数冲突与校验 <!-- U-67 -->

```js
new Mcall({ type: 'wait', maxWait: 5000 }); // 合法：等价的纯手动 + 兜底
new Mcall({ wait: 5000 });                  // 合法：等价 maxWait = 5000
new Mcall({ wait: 0 });                     // 合法：maxWait = 0，关闭兜底
new Mcall({ wait: 5000, maxWait: 3000 });   // 抛错：wait 与 maxWait 同时出现
new Mcall({ delay: 300, wait: 5000 });      // 抛错：含 wait 的多主参数组合
```

## 场景 7：`done()` 的用法 <!-- U-68 -->

```js
const task = new Mcall({ type: 'wait' });
const p = task.done();       // 先挂，等下一次 end

task(() => console.log('A'));
task.exec();                 // 执行 A
task.exec('end');            // 关窗 → end → p resolve
await p;
```

结论：`done()` 等的是「下一次 `end`」；纯手动模式没有计时器，必须先显式结束，否则 `done()` 永久挂起。

## wait 模式使用边界速查 <!-- U-69 -->

### 计时与窗口 <!-- U-70 -->

| 对象 | 后续 run | exec() | pause 期间 | 到期行为 |
|---|---|---|---|---|
| `maxWait` 计时 | 按 `opt.cycle`：`'run'`（默认）重置，`'open'` 不重置 | 不重置 | 已 arm 的保留，到期只记 `shouldEnd` | 有 pending 执行最后一条并关窗；无 pending 直接关窗派发 `end`；默认 `Infinity` 无计时器 |

### 操作后果（wait 模式） <!-- U-71 -->

| 操作 | 清 pending | 重置计时 | 关窗 | end |
|---|---|---|---|---|
| `run` 成功入队 | 替换旧 pending（`save` 下追加） | 按 `opt.cycle`：`'run'` 是，`'open'` 否 | 否 | 否 |
| `exec()` | 有 pending 时是 | 否 | 否 | 否 |
| `exec('end')` | 是 | 是 | 是 | active == 0 时（显式必达） |
| `clear()` | 是 | 是 | 是 | active == 0 时（显式必达） |
| `cancel()` 命中 | 是 | 否 | 否 | 否（窗内消费留待到期或显式结束） |
| `set()` | 是（flush） | 是 | 是 | active == 0 时（显式必达） |
| `close()` | 是 | 是 | 是 | 强制（不等 active） |
| `maxWait` 到期 | 是 | 是 | 是 | active == 0 时 |

### 常见误用与正确姿势 <!-- U-72 -->

| 误用 | 现象 | 正确姿势 |
|---|---|---|
| 纯手动模式下只 `await done()` | 永久挂起 | 先挂 `done()`，再 `exec('end')` |
| 以为 `{ wait }` 的兜底只从开窗算一次 | 每次 `run` 都把到期时间推后 | 需要硬截止传 `opt: { cycle: 'open' }` |
| 用 `exec()` 当收尾 | 窗口继续 | 收尾用 `exec({ type: 'end' })` |
| `wait` 与 `maxWait` 同时传 | 抛 `MCALL_INVALID_OPTION` | 二选一；`wait` 键本身就是 maxWait 简写 |
| 以为 `{ wait: 0 }` 会立即执行 | `0` 表示关闭兜底 | 立即执行请调 `exec()` |
| 未监听 `error` 就依赖 `done()` | 错误走 `unhandledRejection` | 监听 `onError` 或读 `end.errors` |
