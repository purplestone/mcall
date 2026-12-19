/**
 * 通用 API 测试 · 契约来源 R-03…R-19 / S-01…S-22 / P-02–P-04
 *
 * 框架：test/support/runner.ts（file / test(id, title, call) / exports() / sleep / assert）
 */
import * as runner from './support/runner';

const { file, test, sleep } = runner;
const assert: typeof runner.assert = runner.assert;
const { Mcall } = runner.exports();

file('common');

test('T-evxjmu', '模式推断：0 主参数 → delay；单主参数 → 对应模式', () => {
    assert.strictEqual(new Mcall().stats().mode, 'delay');
    assert.strictEqual(new Mcall({ delay: 50 }).stats().mode, 'delay');
    assert.strictEqual(new Mcall({ num: 2 }).stats().mode, 'num');
    assert.strictEqual(new Mcall({ gap: 100 }).stats().mode, 'gap');
    assert.strictEqual(new Mcall({ batch: 1 }).stats().mode, 'batch');
    assert.strictEqual(new Mcall({ type: 'wait' }).stats().mode, 'wait');
    assert.strictEqual(new Mcall({ wait: 100 }).stats().mode, 'wait');
});

test('T-50hxq1', '冲突组合与未知键报错', () => {
    const isInvalid = (e: any) => e && e.code === 'MCALL_INVALID_OPTION';
    assert.throws(() => new Mcall({ delay: 100, num: 2, gap: 50 }), isInvalid);
    assert.throws(() => new Mcall({ wait: 100, maxWait: 50 }), isInvalid);
    assert.throws(() => new Mcall({ gap: 100, maxWait: 50 }), isInvalid);
    assert.throws(() => new Mcall({ nope: 1 } as any), isInvalid);
    assert.throws(() => new Mcall({ type: 'blur' } as any), isInvalid);
});

test('T-2a4om1', '事件顺序：run → exec → execAfter → execDone → end → end（close 强制）→ close', async () => {
    const task = new Mcall({ delay: 40, maxWait: 0 });
    const seq: string[] = [];
    (['run', 'exec', 'execAfter', 'execDone', 'end', 'close'] as const).forEach((n) => {
        task.on(n as any, () => { seq.push(n); });
    });
    const p = task.done();
    task(() => 1);
    await sleep(80);
    task.close(); // 自然 end 之后 close 仍会强制再派发一次 end
    await p;
    assert.deepStrictEqual(seq, ['run', 'exec', 'execAfter', 'execDone', 'end', 'end', 'close']);
});

test('T-s1dln4', 'exec 事件的 pending 快照冻结（save 且存在监听）', async () => {
    const task = new Mcall({ delay: 40, opt: { pending: 'save' } });
    let observed: any = null;
    task.on('exec', (e: any) => { observed = e.pending; });
    task(() => 1);
    task(() => 2);
    await sleep(80);
    assert.ok(Array.isArray(observed));
    assert.strictEqual(observed.length, 2);
    assert.strictEqual(Object.isFrozen(observed), true);
    assert.strictEqual(Object.isFrozen(observed[0]), true);
});

test('T-6qz5lv', 'closed 后仅 isClosed / close 可用', () => {
    const task = new Mcall();
    task.close();
    assert.strictEqual(task.isClosed(), true);
    assert.throws(() => task.size());
    assert.throws(() => task.stats());
    assert.throws(() => task.isPaused());
    assert.throws(() => task.done());
});

test('T-i9hdym', 'stats 字段与 size()', async () => {
    const task = new Mcall({ delay: 100 });
    task(() => {});
    task(() => {});
    const s = task.stats();
    assert.deepStrictEqual(
        Object.keys(s).sort(),
        ['active', 'closed', 'mode', 'paused', 'pending', 'windowOpen'],
    );
    assert.strictEqual(s.pending, 1);
    assert.strictEqual(s.active, 0);
    assert.strictEqual(s.windowOpen, true);
    assert.strictEqual(s.closed, false);
    assert.strictEqual(task.size(), 1);
    await sleep(150);
});

test('T-pmkjlq', 'cancel 全部命中，逐条 drop(cancelled)', () => {
    const task = new Mcall({ delay: 100, opt: { pending: 'save' } });
    const fn = () => {};
    const arg = { id: 1 };
    const drops: string[] = [];
    task.on('drop', (e: any) => drops.push(e.result));
    task(fn, arg);
    task(fn, arg);
    task(fn, arg);
    assert.strictEqual(task.size(), 3);
    task.cancel(fn, arg);
    assert.strictEqual(task.size(), 0);
    assert.deepStrictEqual(drops, ['cancelled', 'cancelled', 'cancelled']);
});

test('T-f7tg0u', '事件回调中直接调用受限方法抛 MCALL_REENTRANT', async () => {
    const task = new Mcall({ delay: 40, maxWait: 0 });
    let code = '';
    task.on('end', () => {
        try { task.run(() => {}); } catch (e: any) { code = e && e.code; }
    });
    task(() => {});
    await sleep(80);
    assert.strictEqual(code, 'MCALL_REENTRANT');
});

test('T-vr9xo3', '工厂写法与 new 等价', async () => {
    const factory = (Mcall as any)({ delay: 40, maxWait: 0 });
    const out: string[] = [];
    factory(() => out.push('x'));
    await sleep(80);
    assert.deepStrictEqual(out, ['x']);
    assert.strictEqual(typeof factory.size(), 'number');
});

// ---------------------------------------------------------------- 多实例隔离
// 目的：实例状态（pending / window / count / paused / closed / 计时器 / done）
// 与事件监听必须逐实例独立，防止属性泄露或串用。

test('T-iso-events', '多实例隔离：事件只派发到自己的实例', async () => {
    const a = new Mcall({ delay: 40, maxWait: 0 });
    const b = new Mcall({ delay: 60, maxWait: 0 });
    const seqA: string[] = [];
    const seqB: string[] = [];
    (['run', 'exec', 'execAfter', 'execDone', 'drop', 'end'] as const).forEach((name) => {
        a.on(name as any, () => { seqA.push(name); });
        b.on(name as any, () => { seqB.push(name); });
    });
    a(() => 'a1');
    a(() => 'a2'); // 只让 a 产生一次 drop(replaced-run)
    b(() => 'b1');
    await sleep(120);
    assert.deepStrictEqual(seqA, ['run', 'run', 'drop', 'exec', 'execAfter', 'execDone', 'end']);
    assert.deepStrictEqual(seqB, ['run', 'exec', 'execAfter', 'execDone', 'end']);
    a.close();
    b.close();
});

test('T-iso-state', '多实例隔离：pending / window / pause / set / close 互不影响', () => {
    const a = new Mcall({ delay: 100, maxWait: 0 });
    const b = new Mcall({ delay: 100, maxWait: 0, opt: { pending: 'save' } });
    a(() => {});
    a(() => {});
    b(() => {});
    b(() => {});
    assert.strictEqual(a.size(), 1); // replace：单槽
    assert.strictEqual(b.size(), 2); // save：追加
    assert.strictEqual(a.stats().windowOpen, true);
    assert.strictEqual(b.stats().windowOpen, true);

    b.pause();
    assert.strictEqual(b.isPaused(), true);
    assert.strictEqual(a.isPaused(), false);

    a.set({ delay: 50 }); // 只结算/改参数自身
    assert.strictEqual(a.size(), 0);
    assert.strictEqual(b.size(), 2);

    b.resume(); // 只结算自身
    assert.strictEqual(b.size(), 0);

    a.close();
    assert.strictEqual(a.isClosed(), true);
    assert.strictEqual(b.isClosed(), false);
    b(() => {});
    assert.strictEqual(b.size(), 1);
    b.close();
});

test('T-iso-timers', '多实例隔离：计时到期只结算自己的窗口', async () => {
    const a = new Mcall({ delay: 40, maxWait: 0 });
    const b = new Mcall({ num: 3, maxWait: 0 }); // 无窗口计时器，只能手动结束
    const outA: string[] = [];
    const outB: string[] = [];
    let endsA = 0;
    let endsB = 0;
    a.on('end', () => { endsA += 1; });
    b.on('end', () => { endsB += 1; });
    a(() => { outA.push('A'); });
    b(() => { outB.push('B'); });
    await sleep(80);
    assert.deepStrictEqual(outA, ['A']);
    assert.deepStrictEqual(outB, []);
    assert.strictEqual(endsA, 1);
    assert.strictEqual(endsB, 0);
    assert.strictEqual(b.size(), 1);
    b.exec('end'); // 只结束 b
    assert.deepStrictEqual(outB, ['B']);
    assert.strictEqual(endsB, 1);
    assert.strictEqual(endsA, 1);
    a.close();
    b.close();
});

test('T-iso-lifecycle', '多实例隔离：done / close 不串用', async () => {
    const a = new Mcall({ delay: 20, maxWait: 0 });
    const b = new Mcall({ type: 'wait' }); // 手动模式：done 不会被 a 的 end 带走
    let doneA = false;
    let doneB = false;
    a.done().then(() => { doneA = true; });
    b.done().then(() => { doneB = true; });
    a(() => {});
    await sleep(50);
    assert.strictEqual(doneA, true);
    assert.strictEqual(doneB, false); // a 的 end 不 resolve b 的 done
    assert.strictEqual(a.isClosed(), false);
    assert.strictEqual(b.isClosed(), false);

    a.close(); // 关闭 a 不影响 b
    assert.strictEqual(a.isClosed(), true);
    assert.strictEqual(b.isClosed(), false);
    const out: string[] = [];
    b(() => { out.push('b'); });
    b.exec('end');
    assert.deepStrictEqual(out, ['b']);
    await Promise.resolve(); // done 的 resolve 回调在微任务里
    assert.strictEqual(doneB, true);
    b.close();
});

// ---------------------------------------------------------------- 链式调用
// 契约：pause / resume / next / clear / set / close / on / off 返回实例本身（R-06 / PRD P-02）。

test('T-chain-returns', '链式调用：变更类方法返回实例本身，可连续串联', () => {
    const task = new Mcall({ type: 'wait' });
    const onEnd = () => {};

    assert.strictEqual(task.on('end', onEnd), task);
    assert.strictEqual(task.off('end', onEnd), task);
    assert.strictEqual(task.on('exec', () => {}), task);

    assert.strictEqual(task.pause(), task);
    assert.strictEqual(task.pause('block'), task);
    assert.strictEqual(task.pause({ type: 'block' }), task);
    assert.strictEqual(task.isPaused(), true);

    assert.strictEqual(task.resume(), task);
    assert.strictEqual(task.isPaused(), false);
    assert.strictEqual(task.next(() => {}), task);
    assert.strictEqual(task.clear(), task);
    assert.strictEqual(task.set({ maxWait: 0 }), task);

    assert.strictEqual(task.close(), task);
    assert.strictEqual(task.close(), task); // 幂等
    assert.strictEqual(task.isClosed(), true);
    assert.strictEqual(typeof task, 'function');
    assert.strictEqual(task instanceof Mcall, true);
});

test('T-exec-invalid', '非法 exec 返回值：onError 捕获、未监听时经 console.error，两条通道均包含非法入参', async () => {
    let onErrorCalls = 0;
    const task = new Mcall({ delay: 40, maxWait: 0, onError: () => { onErrorCalls += 1; } });
    const out: number[] = [];
    const drops: string[] = [];
    const errorEvents: unknown[] = [];
    let ends = 0;

    const consoleErrors: string[] = [];
    const origError = console.error;
    console.error = (...args: any[]) => { consoleErrors.push(args.map((a) => String(a)).join(' ')); };
    let ret: any;
    try {
        task.on('error', (e: any) => errorEvents.push(e.error));
        task.on('drop', (e: any) => drops.push(e.result));
        task.on('end', () => { ends += 1; });
        task.on('exec', () => 4); // pending 只有 2 条时序号 4 越界
        task(() => out.push(1));
        task(() => out.push(2));
        ret = task.exec({ type: 'end' });
    } finally {
        console.error = origError; // 必须恢复，避免污染其他用例输出
    }

    assert.strictEqual(ret && ret.type, 'execAfter'); // 非法值按默认路径继续结算
    assert.deepStrictEqual(out, [2]);                 // 默认执行最后一条
    assert.deepStrictEqual(drops, ['replaced-run']);
    assert.strictEqual(ends, 1);
    assert.strictEqual(consoleErrors.length, 0, `注册 error 监听后不应 console.error：${consoleErrors.join(' | ')}`);
    assert.strictEqual(errorEvents.length, 1, 'error 事件应收到一次内部诊断');
    assert.match(String(errorEvents[0]), /4/);
    assert.strictEqual(onErrorCalls, 1, 'onError 构造回调也应收到该内部诊断（与 task.on(error) 同通道）');

    // 第二条通道：未注册 error 监听时，同一内部诊断经 console.error 上报，消息同样包含非法返回值
    const consoleErrors2: string[] = [];
    const origError2 = console.error;
    console.error = (...args: any[]) => { consoleErrors2.push(args.map((a) => String(a)).join(' ')); };
    try {
        const task2 = new Mcall({ delay: 40, maxWait: 0 });
        const out2: number[] = [];
        task2.on('exec', () => 4); // pending 只有 2 条时序号 4 越界
        task2(() => out2.push(1));
        task2(() => out2.push(2));
        task2.exec({ type: 'end' });
        await Promise.resolve(); // 内部诊断经微任务异步上报
        assert.deepStrictEqual(out2, [2], '未注册 error 监听时仍按默认路径继续结算');
        assert.strictEqual(consoleErrors2.length, 1, '未注册 error 监听时应经 console.error 上报一次');
        assert.match(consoleErrors2[0], /4/, 'console.error 上报消息也应包含非法返回值');
    } finally {
        console.error = origError2;
    }
});

test('T-callback-error', '事件回调抛错：注册 error 监听时派发 error 事件、不再 console.error', async () => {
    const task = new Mcall({ delay: 20, maxWait: 0 });
    const seen: unknown[] = [];
    let endErrors: unknown[] | undefined;

    const consoleErrors: string[] = [];
    const origError = console.error;
    console.error = (...args: any[]) => { consoleErrors.push(args.map((a) => String(a)).join(' ')); };
    try {
        task.on('error', (e: any) => seen.push(e.error));
        task.on('exec', () => { throw new Error('exec-listener-boom'); });
        task.on('end', (e: any) => { endErrors = e.errors; });
        task(() => {});
        task.exec({ type: 'end' });
        await sleep(0);
    } finally {
        console.error = origError; // 必须恢复，避免污染其他用例输出
    }

    assert.strictEqual(consoleErrors.length, 0, `注册 error 监听后不应 console.error：${consoleErrors.join(' | ')}`);
    assert.strictEqual(seen.length, 1, 'error 事件应收到 exec 监听抛出的错误');
    assert.match(String(seen[0]), /exec-listener-boom/);
    assert.strictEqual(endErrors, undefined, '内部诊断不计入 end.errors');
});

test('T-chain-flow', '链式调用：返回实例可继续 run/exec，状态机正常推进', async () => {
    const task = new Mcall({ type: 'wait' });
    const out: number[] = [];
    const accepted = task
        .on('execDone', () => {})
        .pause()
        .resume()
        .run(() => { out.push(1); });
    assert.strictEqual(accepted, true);
    assert.deepStrictEqual(out, []);

    const after = task.exec('end');
    assert.strictEqual(after && (after as any).type, 'execAfter');
    assert.deepStrictEqual(out, [1]);
    assert.strictEqual(task.stats().windowOpen, false);
    assert.strictEqual(task.size(), 0);

    const done = task.done();
    assert.strictEqual(task.close(), task); // close 强制 end → done resolve
    await done;
});
