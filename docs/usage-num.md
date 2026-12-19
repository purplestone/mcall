# `num` 模式使用说明

```js
import Mcall from 'mcall';
const task = new Mcall({ num: 3 });
```

`num` 是计数防抖：数够 `num` 条再执行，执行的是窗口内最后一条；数不够时由 `maxWait` 兜底。与 `delay` 的区别是触发源不是时间，而是计数。

## 先记住 num 模式核心规则 <!-- U-37 -->

- 计数防抖：每成功入队 `count += 1`；`count` 达到 `num` 阈值时，在本次 `run` 内同步关窗，并执行当前 pending（最后一条）。
- 默认：`num` 必填正整数，`maxWait = 2000ms` 兜底，`leading = false`，一个周期只执行最后一条。
- `maxWait` 默认 `opt.cycle:'run'`：每次成功入队重置（`'open'` 时从开窗起算、后续 `run` 不重置）；`0` / `Infinity` 关闭兜底。
- `num = 1` 时每次 `run` 立即执行并关窗，end 频率与 `leading` 无关。
- `exec()` 手动消费 pending 并清零 `count`，窗口继续；`exec('end')` / `clear()` / `set()` / `close()` 关窗。
- `{ num: 2, delay: 4000 }` → num 模式，`delay` 是 `maxWait` 的别名（4s 兜底），不是第二个计时器。

## 场景 1：基础计数 <!-- U-38 -->

数够 3 条执行最后一条。

```js
const task = new Mcall({ num: 3 });

task(() => console.log('A')); // count=1
task(() => console.log('B')); // count=2；A 被替换 → drop(replaced-run)
task(() => console.log('C')); // count=3 达标 → 执行 C、关窗 → end
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task
  participant F as 执行函数

  C->>T: run(fnA)（count=1）
  C->>T: run(fnB)（count=2）
  T->>T: drop(replaced-run, fnA)
  C->>T: run(fnC)（count=3 达标）
  T->>F: call fnC
  F->>F: 执行 C
  T->>T: 关窗 → end
```

边界：达标时只执行最后一条，前两条各记一次 `drop(replaced-run)`。

## 场景 2：`num = 1` 每次立即执行 <!-- U-39 -->

```js
const task = new Mcall({ num: 1 });
task(() => console.log('A')); // 立即执行 A 并关窗 → end
task(() => console.log('B')); // 新周期，立即执行 B 并关窗 → end
```

结论：`num = 1` 等价「每条都立即执行」，`leading` 开关不影响 end 频率（首个 run 即达标）。

## 场景 3：计数未达标的兜底 <!-- U-40 -->

调用稀疏时计数永远凑不齐，靠 `maxWait` 到期执行最后一条。

```js
const task = new Mcall({ num: 5 }); // maxWait 默认 2000，cycle 默认 'run'

task(() => console.log('A')); // t=0 开窗，count=1
setTimeout(() => task(() => console.log('B')), 500); // t=500，count=2；兜底重置到 2500
// t≈2500 maxWait 兜底到期：执行 B 并关窗 → end
```

边界：默认 `opt.cycle:'run'` 下，每次成功入队都把兜底推到「最后一次成功入队 + `maxWait`」；`opt.cycle:'open'` 时只从首次成功入队起算一次（`{ num: 5, opt: { cycle: 'open' } }`）。

## 场景 4：`exec()` 清零计数、窗口继续 <!-- U-41 -->

```js
const task = new Mcall({ num: 3, maxWait: 0 }); // 关闭兜底

task(() => console.log('A')); // count=1
task(() => console.log('B')); // count=2
task.exec();                  // 执行 B 并清零 count；窗口继续、不关窗
task(() => console.log('C')); // count=1
task(() => console.log('D')); // count=2
task(() => console.log('E')); // count=3 达标 → 执行 E 并关窗
```

结论：`exec()` 是「提前结算」，会执行 pending、清零计数，但窗口不关；要结束周期用 `exec({ type: 'end' })`。

## 场景 5：`leading: true` 首条立即执行，仍计入阈值 <!-- U-42 -->

```js
const task = new Mcall({ num: 2, leading: true });

task(() => console.log('L0')); // 首条立即执行，count=1，窗口继续
task(() => console.log('L1')); // count=2 达标 → 执行 L1 并关窗
```

结论：leading 消费同样计入 `num` 阈值——首条立即执行不代表本周期提前结束。

## 场景 6：`pause()` / `resume()` —— 计数达标记意图 <!-- U-43 -->

```js
const task = new Mcall({ num: 2, maxWait: 0 });

task(() => console.log('A')); // count=1
task.pause();
task(() => console.log('B')); // paused 下入队：不开窗、不重置计时；count=2 达标 → 只记 shouldEnd
task.resume();                // 兑现：执行 B 并关窗 → end
```

边界：

- paused 下入队仍然派发 `run`、仍然计数（否则计数永远凑不齐）；只是不开窗、不 arm、不 reset。
- paused 下计数达成只记 `shouldEnd`，不关窗；`resume()` 时兑现。
- `pause('block')` 完全忽略入队，不计入计数。

## 场景 7：与 `delay` 别名组合 <!-- U-44 -->

```js
const task = new Mcall({ num: 2, delay: 4000 }); // num 模式，maxWait = 4000
```

结论：`delay` 在这里只是 `maxWait` 的别名（4s 兜底），窗口计时仍由计数驱动；真正的 `delay` 模式请用 `{ delay: 4000 }`。

## num 模式使用边界速查 <!-- U-45 -->

### 计时与窗口 <!-- U-46 -->

| 对象 | 后续 run | exec() | cancel() | 到期行为 |
|---|---|---|---|---|
| 计数窗口 | 计数累加；`cycle:'run'`（默认）下重置 maxWait，`'open'` 下不重置 | 清零 count、不关窗 | 不重置 | 计数达标或 maxWait 到期：执行最后一条并关窗 → end |

### 操作后果（num 模式） <!-- U-47 -->

| 操作 | 清 pending | 重置 count | 关窗 | end |
|---|---|---|---|---|
| `run` 成功入队 | 替换旧 pending（`save` 下追加） | +1 | 达标时是（run 内同步） | active == 0 时 |
| `exec()` | 有 pending 时是 | 是 | 否 | 否 |
| `exec('end')` | 是 | 是 | 是 | active == 0 时（显式必达） |
| `clear()` | 是 | 是 | 是 | active == 0 时（显式必达） |
| `cancel()` 命中 | 是 | 否 | 否 | 否（窗内消费留待到期） |
| `set()` | 是（flush） | 是 | 是 | active == 0 时（显式必达） |
| `close()` | 是 | 是 | 是 | 强制（不等 active） |
| `num` 达标 / `maxWait` 到期 | 是 | 是 | 是 | active == 0 时 |

### 常见误用与正确姿势 <!-- U-48 -->

| 误用 | 现象 | 正确姿势 |
|---|---|---|
| 以为 `num` 有 `delay` 计时器 | 稀疏调用迟迟不执行 | 靠 `maxWait` 兜底，或显式 `exec()` |
| 以为 `maxWait` 一定从开窗起算 | 每次 `run` 都把到期时间推后 | 默认 `cycle:'run'`；要硬截止用 `opt: { cycle: 'open' }` |
| 用 `exec()` 收尾 | 窗口继续、后续 run 续命 | 收尾用 `exec({ type: 'end' })` |
| 先触发 end 再 `await done()` | 永久挂起 | 先 `const p = task.done()`，再触发 |
| `num <= 0` / 非整数 | 抛 `MCALL_INVALID_OPTION` | `num` 必须是正整数 |
| 在 paused 下期待达标即执行 | 只记 `shouldEnd` | `resume()` 时兑现 |
