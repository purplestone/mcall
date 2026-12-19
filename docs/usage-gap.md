# `gap` 模式使用说明

```js
import Mcall from 'mcall';
const task = new Mcall({ gap: 300 });
```

`gap` 是节流：窗口是固定的 `gap` 周期，周期开头执行首条（`leading` 默认 `true`），周期内后续调用只保留最后一条，周期末执行它。

## 先记住 gap 模式核心规则 <!-- U-49 -->

- 节流：默认 `gap = 200ms`；`leading` 默认 `true`，即窗口首条立即执行。
- 一个周期最多执行两条：首条（leading）+ 周期末最后一条；周期内 `run` 只替换 pending。
- 周期计时**不因**后续 `run` / `exec()` / `cancel()` 重置；周期到期必关窗。
- `gap` **不支持** `maxWait`，传入报错；`{ delay, gap }` 组合走的是 `delay` 模式（`maxWait = gap`），不是 gap 模式。
- `exec()` 立即消费 pending，不关窗、不重置周期；`exec('end')` / `clear()` / `set()` / `close()` 关窗。
- 每个周期到期都关窗；窗内有消费（执行 / 替换 / 取消等）即派发 `end`。

## 场景 1：基础节流 <!-- U-50 -->

```js
const task = new Mcall({ gap: 300 });

task(() => console.log('1')); // t=0 立即执行（leading）
task(() => console.log('2')); // 被 3 替换 → drop(replaced-run)
task(() => console.log('3')); // t≈300 周期末执行
// t=300 关窗（窗内有消费）→ end
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task
  participant W as gap 周期
  participant F as 执行函数

  C->>T: t=0 run(fn1)
  T->>F: leading：立即执行 fn1
  T->>W: arm gap=300（t=300 到期）
  C->>T: t=100 run(fn2)
  C->>T: t=150 run(fn3)
  T->>T: drop(replaced-run, fn2)
  W->>T: t=300 周期到期
  T->>F: 执行 fn3（最后一条）
  T->>T: 关窗 → end
```

## 场景 2：`leading: false` —— 首条等周期末 <!-- U-51 -->

```js
const task = new Mcall({ gap: 300, leading: false });

task(() => console.log('A')); // 不立即执行；t=300 周期末执行 A
// t=300 执行 A、关窗 → end
```

边界：`leading: false` 下首条不执行，周期内再 run 会替换它（latest-wins），周期末只执行最后一条。

## 场景 3：持续调用 —— 每周期执行末条 <!-- U-52 -->

```js
const task = new Mcall({ gap: 200 });

let n = 0;
const call = () => {
  task(() => console.log(`第 ${n += 1} 次`));
  setTimeout(call, 50); // 每 50ms 一次，远快于 gap
};
call();
// t=0 执行第 1 次；之后每 200ms 执行当时最后一条，直到停止调用
```

结论：调用越密，`gap` 越接近「每 `gap` 毫秒执行一次最新值」；周期计时不会被高频 run 重置。

## 场景 4：`exec()` 手动消费 —— 不关窗、不重置周期 <!-- U-53 -->

```js
const task = new Mcall({ gap: 300 });

task(() => console.log('A')); // t=0 执行 A（leading）
task(() => console.log('B')); // t=50 入队 B
task.exec();                  // t=100 立即执行 B；周期不重置，仍 t=300 到期
// t=300 周期到期：无 pending → 关窗 → end（窗内已有消费）
```

边界：`exec()` 无 pending 时 no-op，返回 `undefined`，不派发事件；周期照常走完。

## 场景 5：`pause()` / `resume()` <!-- U-54 -->

```js
const task = new Mcall({ gap: 300 });

task(() => console.log('A')); // t=0 执行 A
task(() => console.log('B')); // t=50 入队 B
task.pause();                 // 周期计时保留
// t=300 周期到期：只记 shouldEnd，不消费、不关窗、不重挂
task.resume();                // 兑现：执行 B 并关窗 → end
```

边界：paused 下入队不开窗、不 arm、不 reset；`resume()` 时若此前无窗口且有 pending，则开窗并起算（起点 = resume 时刻）。

## 场景 6：`gap` 不支持 `maxWait` <!-- U-55 -->

```js
new Mcall({ gap: 300, maxWait: 1000 }); // 抛 MCALL_INVALID_OPTION
```

结论：`gap` 的节奏由周期固定，没有「兜底」概念；要兜底请改用 `{ delay, gap }`（→ delay 模式，`maxWait = gap`）或 `delay` 模式。

## 场景 7：参数校验 <!-- U-56 -->

```js
new Mcall({ gap: 0 });    // 抛错：gap 作为模式参数必须 > 0
new Mcall({ gap: -100 }); // 抛错
new Mcall({ gap: 300 });  // 合法，省略时取 200
```

## gap 模式使用边界速查 <!-- U-57 -->

### 计时与窗口 <!-- U-58 -->

| 对象 | 后续 run | exec() | cancel() | 到期行为 |
|---|---|---|---|---|
| gap 周期 | **不重置** | 不重置 | 不重置 | 有 pending 执行最后一条并关窗；无 pending 直接关窗（窗内有消费才 end） |

### 操作后果（gap 模式） <!-- U-59 -->

| 操作 | 清 pending | 重置周期 | 关窗 | end |
|---|---|---|---|---|
| `run` 成功入队 | 替换旧 pending（`save` 下追加） | 否 | 否 | 否 |
| `exec()` | 有 pending 时是 | 否 | 否 | 否 |
| `exec('end')` | 是 | 是 | 是 | active == 0 时（显式必达） |
| `clear()` | 是 | 是 | 是 | active == 0 时（显式必达） |
| `cancel()` 命中 | 是 | 否 | 否 | 否（窗内消费留待到期） |
| `set()` | 是（flush） | 是 | 是 | active == 0 时（显式必达） |
| `close()` | 是 | 是 | 是 | 强制（不等 active） |
| 周期到期 | 是 | 是 | 是 | active == 0 时 |

### 常见误用与正确姿势 <!-- U-60 -->

| 误用 | 现象 | 正确姿势 |
|---|---|---|
| 给 `gap` 传 `maxWait` | 抛 `MCALL_INVALID_OPTION` | `gap` 无兜底；要兜底用 `{ delay, gap }` 或 `delay` |
| 以为 `leading` 默认 `false` | 首条没有立即执行 | `gap` 的 `leading` 默认 `true` |
| 高频调用期待每次执行 | 每周期只执行末条 | 需要逐条请改用 `batch` 或自行排队 |
| `gap <= 0` | 抛错 | `gap` 必须 > 0，省略取 200 |
| 用 `exec()` 收尾 | 周期继续 | 收尾用 `exec({ type: 'end' })` |
