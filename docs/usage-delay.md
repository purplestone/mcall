# `delay` 模式使用说明

```js
import Mcall from 'mcall';
const task = new Mcall({
  type: 'delay'
});
```

## 先记住 delay 模式核心规则 <!-- U-01 -->

- 默认：`delay = 300ms`，`maxWait = 2000ms`，`leading = false`；兜底硬截止 = 首次 `run` 后 `delay + maxWait` = **2300ms**。
- 默认行为是 **trailing + latest-wins**：连续 `run()` 时只保留最后一条，静默 `delay` 后执行最后一条。
- 每次成功入队新的 `run()`：默认（`replace`）替换旧 pending 并即时派发 `drop(replaced-run)`；`opt.pending:'save'` 下追加、结算时才 drop（见场景 15）。两种模式都会重置 `delay` 计时窗口。
- `maxWait` 是**窗口时间之后的额外兜底时间**：本周期第一次 `run()` 开窗后，经过 `delay + maxWait` 强制关窗并执行当时最后一条 pending；后续 `run()` 只重置 `delay`，**不重置**这个硬截止，用于防止持续 `run` 把任务“饿死”。`maxWait: 0` 或 `Infinity` 表示取消兜底。
- `leading: true` 表示本窗口第一次 `run()` 立即执行，之后仍然可以 trailing 执行最后一条，即 **leading + trailing + latest-wins**。
- `exec()` 可手动提前触发；`pause()`/`resume()`、`clear()`、`cancel()`、`close()` 都会影响 pending。
- `delay` 必须大于 0；`maxWait` 可以为 `0` 或 `Infinity` 表示取消兜底。

---

## 场景 1：基础 trailing + latest-wins <!-- U-02 -->

连续调用，只有最后一条执行。

```js
const task = new Mcall({
  delay: 300,
  maxWait: 0, // 关闭兜底，只看纯 delay
});

task(() => console.log('A')); // t=0
setTimeout(() => task(() => console.log('B')), 100);
setTimeout(() => task(() => console.log('C')), 200);

// t=500 左右执行 C
// A、B 被 replaced，不会执行
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task
  participant W as 窗口 delay
  participant M as 兜底 maxWait
  participant F as 执行函数

  Note over M: maxWait=0 关闭兜底

  C->>T: t=0 run(fnA)
  T->>W: 启动 delay=300ms
  Note over W: pending=fnA

  C->>T: t=100 run(fnB)
  T->>T: drop(replaced-run, fnA)
  T->>W: 重置 delay=300ms
  Note over W: pending=fnB

  C->>T: t=200 run(fnC)
  T->>T: drop(replaced-run, fnB)
  T->>W: 重置 delay=300ms
  Note over W: pending=fnC

  W->>T: t≈500 delay 到期
  T->>F: call fnC
  F->>F: 执行 fnC()
  Note over T: 清空 pending，关闭窗口

```

边界：如果最后一次调用后一直不再调用，则 `delay` 到期后执行最后一条。

---


## 场景 2：默认 `maxWait` 兜底 —— 持续调用不被饿死 <!-- U-03 -->

调用间隔比 `delay` 短时，`delay` 计时器被无限重置，永远轮不到到期；此时默认 `maxWait: 2000` 的硬截止兜底。

```javascript
const task = new Mcall({ delay: 300 }); // maxWait 默认 2000，硬截止 = 300 + 2000 = 2300ms

let n = 0;
const call = () => {
  task(() => console.log(`第 ${++n} 次调用`));
  setTimeout(call, 200); // 调用每 200ms 一次，快于 delay=300
};
call();
// 若不设兜底，delay 被持续重置，任务永远不执行。
// 有 maxWait：首次 run 后 2300ms 硬截止，强制执行当时最后一条。
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task
  participant W as delay 计时器
  participant M as maxWait 硬截止
  participant F as 执行函数

  C->>T: t=0 run(fn0)
  T->>W: arm delay=300（t=300 到期）
  T->>M: arm 硬截止 = t=2300（一次性，永不重置）

  loop 每 200ms 持续调用（快于 delay）
    C->>T: t=200/400/... run(fnN)
    T->>T: drop(replaced-run, fn(N-1))
    T->>W: 重置 delay（每次推后 300ms）
  end

  Note over W: delay 每次都被重置，永不自行到期
  M->>T: t=2300 硬截止到期
  T->>W: 取消 delay 计时器
  T->>F: call fnN（当时最后一条）
  F->>F: 同步执行完毕
  T->>T: 关窗 → end
```

结论：

- `delay` 每次 run 重置，`maxWait` 硬截止**从不重置**。
- 硬截止到期时**有 pending 执行最后一条**；无 pending 则直接关窗 → end。
- 硬截止 = 首次 run 开窗时刻 + `delay + maxWait`，不是「最后一次 run 后再加」。

---

## 场景 3：`maxWait: 0 / Infinity` —— 关闭兜底的后果 <!-- U-04 -->

关闭兜底后，高频调用会一直替换 pending，**永不执行、永不派发 end**，必须显式收场。

```javascript
const task = new Mcall({ delay: 300, maxWait: 0 }); // 关闭兜底

let n = 0;
const call = () => {
  task(() => console.log('这条永远等不到执行'));
  setTimeout(call, 200);
};
call();
// delay 被无限重置；没有硬截止 → 不执行、不 end、done() 永久挂起

task.exec({ type: 'end' }); // 必须显式结束：强制消费 pending 并关窗 → end
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task
  participant W as delay 计时器
  participant F as 执行函数

  Note over T: maxWait=0，无硬截止

  C->>T: t=0 run(fn0)
  T->>W: arm delay=300
  loop 每 200ms 调用
    C->>T: run(fnN)
    T->>T: drop(replaced-run, fn(N-1))
    T->>W: 重置 delay
  end
  Note over T,W: 永远不执行，也没有 end

  C->>T: exec({type:'end'})
  T->>W: 取消计时器
  T->>F: call 最后一条 fnN
  F->>F: 执行
  T->>T: 关窗 → end（显式指令必达）
```

结论：`maxWait: 0` 与 `Infinity` 都是关闭兜底，含义相同；高频调用场景下必须靠 `exec('end')`、`clear()`、`set()`、`close()` 或降低调用频率来收场。

---

## 场景 4：`leading: true` —— 首条立即执行，仍可 trailing <!-- U-05 -->

首条进入窗口立即执行（窗口照常开启），之后窗口内再入队的按普通 trailing 语义等待。

```javascript
const task = new Mcall({ delay: 300, leading: true, maxWait: 0 });

task(() => console.log('L0'));  // t=0 立即执行 L0
setTimeout(() => task(() => console.log('L1')), 100); // t=100 入队 L1
// t≈400 delay 到期，执行 L1 并关窗
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task
  participant W as delay 计时器
  participant F as 执行函数

  C->>T: t=0 run(fnL0)（窗口首条）
  T->>F: leading：立即 call fnL0
  F->>F: 执行 L0
  Note over T: 首条已消费，窗口继续开启；pending 空

  C->>T: t=100 run(fnL1)
  T->>T: pending=fnL1
  T->>W: 重置 delay → t=400 到期

  W->>T: t=400 delay 到期
  T->>F: call fnL1（trailing）
  F->>F: 执行 L1
  T->>T: 关窗 → end（窗内有 L0、L1 两次消费）
```

边界：若 t=100 没有 run，t=300 delay 到期时 pending 为空 → **直接关窗 → end**（leading 的消费保证 end 会派发）。

结论：`leading: true` 下窗口首条立即执行，窗口不关；后续 run 仍按 trailing + latest-wins 等待 `delay`。一个周期最多执行首条 + 末条共两条。

---

## 场景 5：leading + 持续调用 + 默认 maxWait —— 一个周期两条 <!-- U-06 -->

持续高频调用下，leading 先吃掉首条，硬截止再强制执行末条，兜底全程生效。

```javascript
const task = new Mcall({ delay: 300, leading: true }); // maxWait 默认 2000

let n = 0;
const call = () => {
  task(() => console.log(`第 ${++n} 次`));
  setTimeout(call, 200);
};
call();
// t=0 立即执行第 1 次（leading）
// 后续每 200ms 替换 pending，delay 持续重置
// t≈2300 硬截止：强制执行当时最后一条（约第 12 次）
// 本周期共执行 2 条：首条（leading）+ 末条（硬截止）
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task
  participant W as delay 计时器
  participant M as maxWait 硬截止
  participant F as 执行函数

  C->>T: t=0 run(fn0)
  T->>F: leading：立即 call fn0
  T->>W: arm delay=300
  T->>M: arm 硬截止 = t=2300

  loop 每 200ms 持续调用
    C->>T: t=200/400/... run(fnN)
    T->>T: drop(replaced-run, fn(N-1))
    T->>W: 重置 delay
  end

  M->>T: t=2300 硬截止到期
  T->>W: 取消 delay 计时器
  T->>F: call 最后一条 fnN
  F->>F: 执行
  T->>T: 关窗 → end
  Note over T: 周期内共执行 2 条：leading 首条 + 硬截止末条
```

结论：`maxWait` 正常工作不受 `leading` 影响，但周期内执行数从 1 条变为 2 条；`end` 在该周期所有消费 settle 后派发一次。

---

## 场景 6：`exec()` 手动消费 —— 只消费、不关窗、不重置计时 <!-- U-07 -->

`exec()` 把 pending 立即执行掉（等价于把本周期结算提前），但窗口继续、计时器不动。

```javascript
const task = new Mcall({ delay: 1000, maxWait: 0 });

task(() => console.log('A'));  // t=0 入队，delay arm 到 t=1000
setTimeout(() => task.exec(), 50);  // t=50 立即执行 A（不等 t=1000）
setTimeout(() => task(() => console.log('B')), 200); // t=200 入队 B，重置 delay
// 计时器从 t=200 重新数 1000ms → t=1200 执行 B 并关窗
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task
  participant W as delay 计时器
  participant F as 执行函数

  C->>T: t=0 run(fnA)
  T->>W: arm delay=1000（t=1000 到期）

  C->>T: t=50 exec()
  T->>F: 立即 call fnA
  F->>F: 执行 A
  Note over T,W: 只消费不关窗；计时器不重置，仍在原定到期点计数

  C->>T: t=200 run(fnB)
  T->>T: pending=fnB
  T->>W: run 重置 delay → t=1200

  W->>T: t=1200 到期
  T->>F: call fnB
  F->>F: 执行 B
  T->>T: 关窗 → end
```

边界：

- `exec()` 无 pending：no-op，返回 `undefined`，不派发任何事件，不改窗口。
- 若 t=200 的 run 没来：t=1000 到期时 pending 空 → 关窗 → end（窗内有 exec 的消费）。

结论：`exec()` 是「提前结算」，不是「结束周期」；要结束周期必须用 `exec({type:'end'})`（见下节）或用计时到期、`clear()`、`close()`。

---

## 场景 7：`exec({ type: 'end' })` 与 `done()` —— 显式关窗 <!-- U-08 -->

`exec('end')`（字符串与 `{ type: 'end' }` 等价）消费 pending **并关窗**，派发 end；空周期也一样派发——显式指令必达。

```javascript
const task = new Mcall({ delay: 1000, maxWait: 0 });

const p = task.done().then(() => console.log('End')); // 先挂上，等下一次 end

task(() => console.log('A'));
task.exec('end'); // 立即执行 A → 关窗 → end → p resolve

// 空实例收尾：也必须先挂 done 再触发，顺序反了会永远挂起
const t2 = new Mcall();
const p2 = t2.done();
t2.exec('end');   // 空周期同样派发 end
await p2;
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task
  participant F as 执行函数
  participant P as done() Promise

  C->>T: done()
  Note over P: 挂起，等下一次 end

  C->>T: run(fnA)
  C->>T: exec({type:'end'})
  T->>F: call fnA（立即消费）
  F->>F: 同步执行 A
  T->>T: 关窗 → end
  T->>P: resolve(task)

  Note over C,T: 另一种边界：空实例 exec('end') <br/>无 pending 也关窗派发 end（显式指令必达）
```

返回值备忘（按 exec 判定表）：有 pending 且未被拦截 → 返回 `execAfter` 事件对象；无 pending → `undefined`；被 `onExec` 拦下 → `false`；paused 下返回 `'paused'`（见场景 10 补充边界）。

结论：`done()` 等的是「下一次 end」，必须先挂 `done()` 再触发 end，否则会一直挂起；`exec('end')` 是 delay 模式下手动收尾的主要手段。

---

## 场景 8：异步任务 —— end 延后到 settle <!-- U-09 -->

pending 是异步函数时，关窗立即发生，但 `end` 要等 `active == 0`（settle 后）才派发。

```javascript
const task = new Mcall({ delay: 300, maxWait: 0 });

task.done().then(() => console.log('End'));
task(() => new Promise(r => setTimeout(r, 500))); // delay 到期执行，异步 500ms
// t=300 执行 fn；t=800 settle → end → 'End'
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task
  participant F as async fn
  participant P as done() Promise

  C->>T: done()（挂起）
  C->>T: run(fnAsync)

  Note over T: t=300 delay 到期
  T->>F: call fnAsync()
  T->>T: exec / execAfter 派发（不等异步）
  Note over T: 已关窗；active=1 → end 延后

  F->>T: t=800 resolve
  T->>T: execDone → active=0
  T->>T: end 派发
  T->>P: resolve(task)
```

结论：**客观事实不可绕过**——异步未 settle 时 `done()` 不会 resolve；仅 `close()` 可以不等 active 强制 end（见场景 12）。

---

## 场景 9：上一周期未 settle 就开新周期 —— `done()` 合并 <!-- U-10 -->

上一周期异步未 settle 时新 window 已开启，两个周期共用同一个 `done()` Promise，最终合并为一次 `end`。

```javascript
const task = new Mcall({ delay: 300, maxWait: 0 });
const p = task.done(); // 只取一次

task(() => new Promise(r => setTimeout(r, 500)));
task.exec('end');       // 周期1：已关窗，end 延后（异步未 settle）

task(() => console.log('B'));
task.exec('end');       // 周期2：也结束，但仍与周期1合并等待

// 两条全部 settle 后只派发一次 end，p 才 resolve
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task
  participant P as done() Promise

  C->>T: done()
  Note over P: 挂起

  C->>T: run(fnAsync)（周期1 开窗）
  C->>T: exec({type:'end'})
  Note over T: fnAsync 未 settle：周期1 关窗，end 延后

  C->>T: run(fnB)（周期2 开窗）
  C->>T: exec({type:'end'})
  Note over T: fnB 同步 settle：周期2 也结束<br/>先结束的周期不单独派发 end

  Note over T: 双方均 settle 后
  T->>T: 合并为一次 end（errors 按收尾顺序拼接、消费标志取并集）
  T->>P: resolve(task)
```

结论：`end` 事件数 ≤ 周期数；跨周期的 `done()` 只会在一轮合并收尾时 resolve 一次。

---

## 场景 10：`pause()` / `resume()` —— 暂停期间只记意图 <!-- U-11 -->

paused 下入队**不开窗、不 arm、不 reset**；已 arm 的计时器到期只记 `shouldEnd`，`resume()` 时兑现。

### 10a 暂停期间计时到期 <!-- U-12 -->

```javascript
const task = new Mcall({ delay: 300, maxWait: 0 });

task(() => console.log('A'));
task.pause();                 // 暂停：计时器保留
setTimeout(() => task(() => console.log('B')), 100); // 替换 pending，不重置计时
// t=300 计时器到期：只记 shouldEnd，不消费、不关窗
task.resume();                // 已到期 → 走 exec 结算执行 B → 关窗 → end
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task
  participant W as delay 计时器
  participant F as 执行函数

  C->>T: t=0 run(fnA)
  T->>W: arm delay=300
  C->>T: pause()
  Note over T: paused；计时器保留

  C->>T: t=100 run(fnB)
  T->>T: drop(replaced-run, fnA)
  Note over T: 暂停期间入队不开窗、不重置计时

  W->>T: t=300 到期
  T->>T: 只记 shouldEnd（不消费、不关窗、不重挂）

  C->>T: resume()
  T->>T: 走一次 exec 结算 → 选中 fnB
  T->>F: call fnB
  F->>F: 执行 B
  T->>T: 已到期 → 关窗 → end
```

### 10b 暂停期间计时未到期 <!-- U-13 -->

```javascript
const task = new Mcall({ delay: 800 });

task(() => console.log('A'));
task.pause();
setTimeout(() => task(() => console.log('B')), 100); // 替换 pending
setTimeout(() => task.resume(), 200);
// t=200 resume：结算执行 B；窗口继续、原计时器不重新计时
// t=800 原计时器到期：无 pending → 关窗 → end
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task
  participant W as delay 计时器
  participant F as 执行函数

  C->>T: t=0 run(fnA)
  T->>W: arm delay=800
  C->>T: pause()
  C->>T: t=100 run(fnB)
  T->>T: drop(replaced-run, fnA)；不重置计时

  C->>T: t=200 resume()
  Note over T: 未到期且无结束意图
  T->>T: 走一次 exec 结算 → 选中 fnB
  T->>F: call fnB
  F->>F: 执行 B
  Note over T,W: 窗口继续；不重新计时<br/>原计时器仍锁定 t=800 到期

  W->>T: t=800 到期
  T->>T: 无 pending → 关窗 → end（窗内有消费）
```

补充边界：

- **pause 前从未开窗**：`resume()` 时保留 pending 且无窗口 → 开窗并起算计时（起点 = resume 时刻），再走 exec 结算。
- `pause('block')`（等价 `pause({ type: 'block' })`）额外忽略入队：直接返回 `false`，无任何事件。
- paused 下 `exec('end')` 返回 `'paused'` 并记 `shouldEnd`；`clear()` / `set()` 只记录意图；`close()` 穿透 pause 立即强制收尾。

结论：pause 是「冻结窗口推进」，resume 是「按记录意图结算」；原计时器不会因 pause / resume 重新计时。

---

## 场景 11：`clear()` / `cancel()` —— 清空与取消 <!-- U-14 -->

`clear()` 是显式指令：清 pending、重置计时、关窗、**必达 end**（空闲实例同样派发）。

```javascript
const task = new Mcall({ delay: 300 });

task(() => console.log('A'));
task.clear(); // drop(cleared, fnA) → 关窗 → end
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task

  C->>T: t=0 run(fnA)
  Note over T: pending=fnA，窗口开启（delay arm）
  C->>T: t=100 clear()
  T->>T: drop(cleared, fnA)
  T->>T: 清空 pending + 重置计时 → 关窗
  T->>T: end（显式指令必达）
```

`cancel(fn, arg)` 取消**所有** `fn + arg` 同引用命中的条目（逐条 `drop(cancelled)`），不重置计时、不关窗；取消算一次消费。

```javascript
const task = new Mcall({ delay: 300 });
const fnA = () => console.log('A');

task(fnA, 'x');
task.cancel(fnA, 'x'); // fn 与 arg 必须同一引用；命中 → drop(cancelled)
// 窗口继续，delay 计时器不动；t=300 到期 → 无 pending → 关窗 → end（窗内有取消的消费）
```

结论：`clear()` 收尾派发 end，`cancel()` 只是把 pending 消费掉、让窗口继续走完计时。

---

## 场景 12：`close()` —— 穿透一切、强制收尾 <!-- U-15 -->

`close()` 不等运行中任务，立即清 pending、强制 `end`、派发 `close`；之后实例只保留 `isClosed()` / `close()`。

```javascript
const task = new Mcall({ delay: 300 });

task(() => console.log('A'));
task.close();   // drop(closed, fnA) → 强制 end → close
task(() => console.log('B')); // McallError：closed 后其余方法抛错
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task

  C->>T: t=0 run(fnA)
  C->>T: t=100 close()
  T->>T: drop(closed, fnA)
  T->>T: 停止全部计时器；不等待 active，强制 end
  T->>T: close 事件
  Note over C: 之后仅 isClosed() / close() 可用<br/>运行中异步任务的后续结果静默丢弃
```

结论：`close()` 是唯一可以不等 `active == 0` 就派发 `end` 的路径；已入队但执行前 closed 的 `next()` 静默丢弃。

---

## 场景 13：`set()` —— 先按旧参数收尾，再切新参数 <!-- U-16 -->

`set()` 顺序：① 校验新参数（失败即抛、不 flush、不改参数）→ ② 按旧参数 `exec('end')` flush → ③ 应用新参数。空闲实例同样派发 end。

```javascript
const task = new Mcall({ delay: 300, maxWait: 0 });

task(() => console.log('A'));
task.set({ delay: 500, maxWait: 1000 }); // 先执行 A 并 end，再切参数
task(() => console.log('B'));            // 新周期：delay=500、maxWait=1000
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task
  participant F as 执行函数

  C->>T: run(fnA)（当前 delay=300）
  C->>T: set({delay:500})
  Note over T: ① 校验新参数：非法即抛、不 flush
  T->>F: ② 按旧参数 exec('end') flush → call fnA
  F->>F: 执行 A
  T->>T: ③ 关窗 → end（显式指令，空闲实例也派发）→ 应用新参数 delay=500
  C->>T: run(fnB)
  Note over T: 新窗口按 delay=500 计时
```

边界：`set({})` 不改参数但仍 flush + end；flush 中 fn 抛错不回滚新参数；paused 下整体挂起，`resume()` 时按同一顺序兑现。

结论：`set()` 就是「旧参数世界的最后一次 `exec('end')`」，参数只在 flush 后才会切换。

---

## 场景 14：拦截 —— `onRun` 返回 false 与 `onExec` 返回 false <!-- U-17 -->

`onRun` 返回严格 `=== false` 时：不入队、不开窗、不计计数，派发 `drop(false-run)`，仍算一次消费。

```javascript
const blocked = () => console.log('blocked');
const task = new Mcall({ delay: 300, onRun: e => e.fn !== blocked });

task(blocked); // drop(false-run)；没有窗口，不会 end
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task

  C->>T: run(fnBlocked)
  T->>T: onRun 返回 false
  T->>T: 不入队、不开窗、不计 num
  T->>T: drop(false-run, fnBlocked)
  Note over T: 算一次消费，但未开窗 → 后续不会有 end
```

`onExec` 返回 `false` 拦截执行：全部 pending 丢弃（`drop(false-exec)`），不调用 fn；若由计时到期触发，窗口照常关窗并派发 end。

```javascript
const task = new Mcall({ delay: 300, onExec: () => false });

task(() => console.log('A'));
// 到期触发 exec 事件 → 返回 false → drop(false-exec) → 关窗 → end
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task

  C->>T: run(fnA)
  Note over T: t=300 delay 到期，触发结算
  T->>T: exec 事件；onExec 返回 false
  T->>T: drop(false-exec, fnA)
  T->>T: 不调用 fn；关窗（拦截计一次消费）→ end
```

结论：两类拦截都**严格 `=== false`** 才生效；`onRun` 拦截的是入队（不开窗），`onExec` 拦截的是执行（窗口照常推进）。

---

## 场景 15：`opt.pending: 'save'` —— 多条 pending 与 exec 监听决定 <!-- U-18 -->

`save` 下 pending 追加保留 0..N 条，结算只执行一条：有 exec 监听决定（`number` / `[fn, arg?]`）则是谁执行谁 drop，其余 `drop(replaced-exec)`；无监听则默认执行最后一条，其余 `drop(replaced-run)`。

```javascript
const task = new Mcall({
  delay: 300, maxWait: 0,
  opt: { pending: 'save' },
  onExec: () => 1, // 每次都执行第二条（索引从 0 起）
});

task(() => console.log('A'));
task(() => console.log('B'));
task(() => console.log('C')); // pending = [A, B, C]，都保留
// 到期结算：执行 B；A、C → drop(replaced-exec)
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task
  participant E as onExec 监听
  participant F as 执行函数

  C->>T: run(fnA)
  C->>T: run(fnB)
  C->>T: run(fnC)
  Note over T: pending=[A,B,C]（save 追加，不替换）

  Note over T: t=300 delay 到期，触发结算
  T->>E: exec(pending=[A,B,C])
  E-->>T: return 1（指定执行 fnB）
  T->>T: drop(replaced-exec, fnA)
  T->>T: drop(replaced-exec, fnC)
  T->>F: call fnB
  F->>F: 执行 B
  T->>T: 关窗 → end
```

边界：无监听时默认执行最后一条，前面的条目 drop 值记为 `replaced-run`；`size()` / `stats().pending` 在 save 下可 > 1，但不保证全部执行。

结论：`replace`（默认）是 latest-wins 单槽；`save` 把「执行哪条」的决定权交给 `exec` 监听，默认仍执行最后一条。

---

## 场景 16：同步 / 异步错误 <!-- U-19 -->

`onError` 是唯一实时捕获通道；监听后错误不再抛给运行时。同步 throw 时 `error` 事件在 `execAfter` 之前派发；`end.errors` 事后可读。

```javascript
const task = new Mcall({ delay: 300, onError: e => console.error('捕获:', e.error) });

task(() => { throw new Error('boom'); });
// 到期执行：exec → error → execAfter(error) → execDone(error) → end
```

```mermaid
sequenceDiagram
  participant C as 调用方
  participant T as task
  participant F as 执行函数

  C->>T: run(fnThrow)
  Note over T: t=300 delay 到期
  T->>F: call fnThrow()
  F-->>T: throw Error('boom')
  T->>T: error 事件（onError 实时捕获，不再向外抛）
  T->>T: execAfter(error) → execDone(error)
  T->>T: 关窗 → end(errors=[Error])
```

边界：

- **未注册 `onError`**：同步 throw 在收尾事件之后向外抛出；异步 reject 走 `unhandledRejection`。
- `done()` **永不 reject**，惯用法是 `await task.done()` 后在 `end.errors` 里取错。
- 执行函数抛出的错误原样透传，mcall 不包装。

结论：delay 模式下错误不打断状态机；监听 `onError`（实时捕获）或读 `end.errors`（事后汇总）是两个按需选择的通道。

---

## delay 模式使用边界速查 <!-- U-20 -->

### 计时与窗口边界 <!-- U-21 -->

| 对象 | 后续 run | exec() | pause 期间 | 到期行为 |
|---|---|---|---|---|
| delay 计时器 | 重置 | 不重置 | 保留，到期只记 `shouldEnd` | 有 pending 执行最后一条并关窗；无 pending 直接关窗 |
| maxWait 硬截止 | **不重置** | 不重置 | 保留，到期只记 `shouldEnd` | 同上；`0` / `Infinity` = 关闭 |

### 操作后果（delay 模式） <!-- U-22 -->

| 操作 | 清 pending | 重置计时 | 关窗 | end |
|---|---|---|---|---|
| run 成功入队 | 替换旧 pending（默认 `replace`）；`save` 下追加 | delay 是 / maxWait 否 | 否 | 否 |
| exec() | 有 pending 时是 | 否 | 否 | 否 |
| exec('end') | 是 | 是 | 是 | active == 0 时（显式必达） |
| clear() | 是 | 是 | 是 | active == 0 时（显式必达） |
| cancel() 命中 | 是 | 否 | 否 | 否（窗内消费留待到期） |
| set() | 是（flush） | 是 | 是 | active == 0 时（显式必达） |
| close() | 是 | 是 | 是 | 强制（不等 active） |
| delay / maxWait 到期 | 是 | 是 | 是 | active == 0 时 |

### 常见误用与正确姿势 <!-- U-23 -->

| 误用 | 现象 | 正确姿势 |
|---|---|---|
| 先触发 end 再 `await done()` | 永久挂起 | 先 `const p = task.done()`，再触发 |
| `maxWait: 0` + 高频调用 | 永不执行、无 end | 显式 `exec('end')` / `clear()` / 降频 |
| 把 `exec()` 当关窗 | 窗口继续，后续 run 续命 | 收尾用 `exec({ type: 'end' })` |
| `cancel()` 用不同引用 | 不命中、无 drop | `fn` 与 `arg` 必须同一引用 |
| 事件回调中直接 `task(...)` | 抛 `MCALL_REENTRANT` | 用 `task.next(...)` |
| 异步未 settle 就 `close()` | 后续结果静默丢弃 | 需要等待时用 `done()` + `exec('end')` |
| 参数 `delay <= 0` | 抛 `MCALL_INVALID_OPTION` | delay 必须 > 0 |