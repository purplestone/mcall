/**
 * `delay` 模式测试 · 契约来源 R-01…R-20 / S-01…S-22 / U-01…U-23 / P-05 #1–#17
 *
 * 框架：test/support/runner.ts（老框架：file / test(id, title, call) / exports() / sleep / assert / runAll）
 * 运行：ts-node test/run.ts（需在已安装 mcall 的环境）
 */
import * as runner from './support/runner';

const { file, test, sleep, captureNextAsyncError } = runner;
const assert: typeof runner.assert = runner.assert;
const { Mcall } = runner.exports();

file('delay');

type Out = number[];
const mk = (out: Out, v: number) => () => { out.push(v); };

test('T-n8uk2s', '默认 300ms trailing，只执行最后一条', async () => {
    const task = new Mcall();
    const out: Out = [];
    task(mk(out, 1));
    task(mk(out, 2));
    assert.strictEqual(task.size(), 1);
    assert.deepStrictEqual(out, []);
    await sleep(380);
    assert.deepStrictEqual(out, [2]);
    assert.strictEqual(task.size(), 0);
});

test('T-jsmzl7', 'maxWait 兜底先于 trailing 触发', async () => {
    const task = new Mcall({ delay: 120, maxWait: 100 }); // 硬截止 = 220ms
    const out: Out = [];
    // console.time('jsmzl7-0');
    task(mk(out, 0));
    // console.time('jsmzl7');
    await sleep(40); task(mk(out, 1));
    await sleep(40); task(mk(out, 2));
    await sleep(40); task(mk(out, 3));
    await sleep(40); 
    // console.timeEnd('jsmzl7-0');
    // console.timeEnd('jsmzl7');
    task(mk(out, 4)); // t≈160，仍在硬截止内
    await sleep(90);                  // t≈250：兜底已于 220 触发
    assert.deepStrictEqual(out, [4]);
});

test('T-a2x3h8', 'maxWait: 0 关闭兜底，停止调用后才执行', async () => {
    const task = new Mcall({ delay: 80, maxWait: 0 });
    const out: Out = [];
    task(mk(out, 1));
    await sleep(40); task(mk(out, 2));
    await sleep(40); task(mk(out, 3)); // t=80：无兜底，不应执行
    assert.deepStrictEqual(out, []);
    await sleep(120);                  // t=200：最后一次 run 后 80ms
    assert.deepStrictEqual(out, [3]);
});

test('T-a4ibkx', 'leading 首条立即执行，仍可 trailing', async () => {
    const task = new Mcall({ delay: 100, leading: true, maxWait: 0 });
    const out: Out = [];
    task(mk(out, 1));
    await sleep(20);
    assert.deepStrictEqual(out, [1]);
    task(mk(out, 2));
    await sleep(150);
    assert.deepStrictEqual(out, [1, 2]);
});

test('T-0hhsk2', 'exec() 只消费、不关窗、不重置计时', async () => {
    const task = new Mcall({ delay: 150, maxWait: 0 });
    const out: Out = [];
    task(mk(out, 1));
    await sleep(50);
    task.exec();
    assert.deepStrictEqual(out, [1]);
    task(mk(out, 2));
    await sleep(120); // t=170，未到 200
    assert.deepStrictEqual(out, [1]);
    await sleep(60);  // t=230
    assert.deepStrictEqual(out, [1, 2]);
});

test('T-8vajvj', 'exec(end) 关窗派发 end，done() resolve', async () => {
    const task = new Mcall({ delay: 200 });
    const out: Out = [];
    const p = task.done();
    task(mk(out, 1));
    const ret = task.exec({ type: 'end' }) as any;
    assert.deepStrictEqual(out, [1]);
    assert.strictEqual(ret && ret.type, 'execAfter');
    await p;
    assert.strictEqual(task.size(), 0);
});

test('T-neubnw', '异步任务：end 延后到 settle', async () => {
    const task = new Mcall({ delay: 50, maxWait: 0 });
    let settled = false;
    let ends = 0;
    task.on('end', () => { ends += 1; });
    task(() => new Promise<void>((r) => setTimeout(() => { settled = true; r(); }, 120)));
    await sleep(90);  // 已执行（50ms），未 settle（170ms）
    assert.strictEqual(ends, 0);
    await sleep(140);
    assert.strictEqual(settled, true);
    assert.strictEqual(ends, 1);
});

test('T-jmb4mc', 'pause 下计时到期只记 shouldEnd，resume 兑现', async () => {
    const task = new Mcall({ delay: 120, maxWait: 0 });
    const out: Out = [];
    task(mk(out, 1));
    task.pause();
    task(mk(out, 2)); // 替换 1，不重置计时
    await sleep(160); // 计时到期：只记 shouldEnd
    assert.deepStrictEqual(out, []);
    task.resume();    // 已到期 → 执行 2 并关窗
    assert.deepStrictEqual(out, [2]);
    await sleep(20);
    assert.strictEqual(task.size(), 0);
});

test('T-m7l5do', 'clear() 空闲实例同样派发 end', async () => {
    const task = new Mcall();
    let ends = 0;
    task.on('end', () => { ends += 1; });
    task.clear();
    await sleep(10);
    assert.strictEqual(ends, 1);
});

test('T-pe3ro7', 'close() 强制 end → close，之后 size() 抛错', async () => {
    const task = new Mcall({ delay: 200 });
    const seq: string[] = [];
    task.on('end', () => { seq.push('end'); });
    task.on('close', () => { seq.push('close'); });
    task(() => {});
    task.close();
    assert.strictEqual(task.isClosed(), true);
    assert.deepStrictEqual(seq, ['end', 'close']);
    assert.throws(() => task.size());
});

test('T-4ddpxe', 'set() 先按旧参数 flush，再应用新参数', async () => {
    const task = new Mcall({ delay: 200, maxWait: 0 });
    const out: Out = [];
    let ends = 0;
    task.on('end', () => { ends += 1; });
    task(mk(out, 1));
    task.set({ delay: 80 });
    assert.deepStrictEqual(out, [1]);
    assert.strictEqual(ends, 1);
    await sleep(10);
    task(mk(out, 2));
    await sleep(120); // 新参数 80ms
    assert.deepStrictEqual(out, [1, 2]);
});

test('T-u8pp5p', 'onRun 返回 false：drop(false-run)，不入队不开窗', async () => {
    const task = new Mcall({ delay: 60, onRun: () => false });
    const drops: string[] = [];
    let ends = 0;
    task.on('drop', (e: any) => drops.push(e.result));
    task.on('end', () => { ends += 1; });
    task(() => {});
    assert.strictEqual(task.size(), 0);
    await sleep(100);
    assert.deepStrictEqual(drops, ['false-run']);
    assert.strictEqual(ends, 0);
});

test('T-fbp817', 'onExec 返回 false：drop(false-exec)，不调用 fn，仍关窗 end', async () => {
    const task = new Mcall({ delay: 60, maxWait: 0, onExec: () => false });
    let called = false;
    const drops: string[] = [];
    let ends = 0;
    task.on('drop', (e: any) => drops.push(e.result));
    task.on('end', () => { ends += 1; });
    task(() => { called = true; });
    await sleep(100);
    assert.strictEqual(called, false);
    assert.deepStrictEqual(drops, ['false-exec']);
    assert.strictEqual(ends, 1);
});

test('T-ogu45b', 'save 下 exec 监听指定序号，其余 drop(replaced-exec)', async () => {
    const task = new Mcall({ delay: 60, opt: { pending: 'save' }, onExec: () => 1 });
    const out: string[] = [];
    const drops: string[] = [];
    task.on('drop', (e: any) => drops.push(e.result));
    task(() => out.push('A'));
    task(() => out.push('B'));
    task(() => out.push('C'));
    assert.strictEqual(task.size(), 3);
    await sleep(100);
    assert.deepStrictEqual(out, ['B']);
    assert.deepStrictEqual(drops, ['replaced-exec', 'replaced-exec']);
});

test('T-j14vw6', '同步 throw：error → execAfter → execDone → end(errors)', async () => {
    const task = new Mcall({ delay: 50, maxWait: 0 });
    const seq: string[] = [];
    let endErrors: unknown[] | undefined;
    task.on('error', () => seq.push('error'));
    task.on('execAfter', () => seq.push('execAfter'));
    task.on('execDone', () => seq.push('execDone'));
    task.on('end', (e: any) => { seq.push('end'); endErrors = e.errors; });
    task(() => { throw new Error('boom'); });
    await sleep(90);
    assert.deepStrictEqual(seq, ['error', 'execAfter', 'execDone', 'end']);
    assert.strictEqual(endErrors && endErrors.length, 1);
});

test('T-q73xj1', '异步 reject：error 在 execAfter 之后、execDone 之前', async () => {
    const task = new Mcall({ delay: 40, maxWait: 0 });
    const seq: string[] = [];
    task.on('error', () => seq.push('error'));
    task.on('execAfter', () => seq.push('execAfter'));
    task.on('execDone', () => seq.push('execDone'));
    task(() => new Promise((_, rej) => setTimeout(() => rej(new Error('async')), 60)));
    await sleep(160);
    assert.deepStrictEqual(seq, ['execAfter', 'error', 'execDone']);
});

test('T-cancel-ref', 'cancel() 按引用命中：未命中保留、命中 drop(cancelled)，窗口继续', async () => {
    const task = new Mcall({ delay: 150, maxWait: 0 });
    const fn = () => {};
    const argA = { id: 'a' };
    const argB = { id: 'b' };
    const drops: string[] = [];
    let ends = 0;
    task.on('drop', (e: any) => drops.push(e.result));
    task.on('end', () => { ends += 1; });
    task(fn, argA);
    task(fn, argB);              // replace → drop(replaced-run)
    assert.strictEqual(task.size(), 1);
    task.cancel(fn, argA);       // 引用不同 → 未命中
    assert.strictEqual(task.size(), 1);
    task.cancel(fn, argB);       // 命中
    assert.strictEqual(task.size(), 0);
    assert.deepStrictEqual(drops, ['replaced-run', 'cancelled']);
    await sleep(200);            // 窗口到期，无 pending → 关窗 → end（窗内有消费）
    assert.strictEqual(ends, 1);
});

test('T-evt-order', 'replace 下事件顺序：run → run → drop → exec → execAfter → execDone → end', async () => {
    const task = new Mcall({ delay: 50, maxWait: 0 });
    const seq: string[] = [];
    (['run', 'drop', 'exec', 'execAfter', 'execDone', 'end'] as const).forEach((n) => {
        task.on(n as any, () => { seq.push(n); });
    });
    task(() => {});
    task(() => {});
    await sleep(120);
    assert.deepStrictEqual(seq, ['run', 'run', 'drop', 'exec', 'execAfter', 'execDone', 'end']);
});

test('T-evt-order-save', 'save 下事件顺序：run → run → exec → drop → execAfter → execDone → end', async () => {
    const task = new Mcall({ delay: 50, maxWait: 0, opt: { pending: 'save' } });
    const seq: string[] = [];
    (['run', 'drop', 'exec', 'execAfter', 'execDone', 'end'] as const).forEach((n) => {
        task.on(n as any, () => { seq.push(n); });
    });
    task(() => {});
    task(() => {});
    await sleep(120);
    assert.deepStrictEqual(seq, ['run', 'run', 'exec', 'drop', 'execAfter', 'execDone', 'end']);
});

test('T-exec-replace', 'onExec 返回 [fn, arg]：整体替换，原条目 drop(replaced-exec)', async () => {
    const out: string[] = [];
    const drops: string[] = [];
    const task = new Mcall({
        delay: 50,
        maxWait: 0,
        onExec: () => [() => { out.push('REPLACED'); }] as any,
    });
    task.on('drop', (e: any) => drops.push(e.result));
    task(() => { out.push('ORIG'); });
    await sleep(120);
    assert.deepStrictEqual(out, ['REPLACED']);
    assert.deepStrictEqual(drops, ['replaced-exec']);
});

test('T-exec-null-arg', 'onExec 返回 [null, arg]：保留原 fn，仅换 arg', async () => {
    const out: unknown[] = [];
    const task = new Mcall({
        delay: 50,
        maxWait: 0,
        onExec: () => [null, 'NEW_ARG'] as any,
    });
    task((arg: unknown) => { out.push(arg); }, 'ORIG');
    await sleep(120);
    assert.deepStrictEqual(out, ['NEW_ARG']);
});

test('T-exec-last-wins', '多个执行监听：最后一个有效返回值生效', async () => {
    const out: string[] = [];
    const task = new Mcall({ delay: 50, maxWait: 0 });
    task.on('exec', () => undefined as any);
    task.on('exec', () => [() => { out.push('SECOND'); }] as any);
    task.on('exec', () => [() => { out.push('THIRD'); }] as any);
    task(() => { out.push('ORIG'); });
    await sleep(120);
    assert.deepStrictEqual(out, ['THIRD']);
});

test('T-exec-noop', 'exec() 无 pending：no-op，返回 undefined，无事件', () => {
    const task = new Mcall({ delay: 50 });
    const events: string[] = [];
    task.on('exec', () => { events.push('exec'); });
    task.on('end', () => { events.push('end'); });
    const ret = task.exec();
    assert.strictEqual(ret, undefined);
    assert.deepStrictEqual(events, []);
    assert.strictEqual(task.size(), 0);
    task.close();
});

test('T-exec-end-empty', '空周期 exec(end)：无 fn、无 exec 事件，仍派发 end', async () => {
    const task = new Mcall({ delay: 50 });
    const seq: string[] = [];
    task.on('exec', () => { seq.push('exec'); });
    task.on('end', () => { seq.push('end'); });
    const p = task.done();
    const ret = task.exec({ type: 'end' });
    assert.strictEqual(ret, undefined);
    assert.deepStrictEqual(seq, ['end']);
    await p;
    task.close();
});

test('T-next-reentry', 'next() 在 execAfter 回调中安全重入', async () => {
    const out: number[] = [];
    const task = new Mcall({ delay: 50, maxWait: 0 });
    task.on('execAfter', () => { task.next(() => { out.push(99); }); });
    task(() => { out.push(1); });
    await sleep(150);
    assert.deepStrictEqual(out, [1, 99]);
});

test('T-invalid-method', '方法入参非法一律抛 MCALL_INVALID_OPTION', () => {
    const task = new Mcall();
    const isInvalid = (e: any) => e && e.code === 'MCALL_INVALID_OPTION';
    assert.throws(() => task.run('not-a-fn' as any), isInvalid);
    assert.throws(() => task.pause('foo' as any), isInvalid);
    assert.throws(() => task.exec('foo' as any), isInvalid);
    assert.throws(() => task.on('unknown' as any, () => {}), isInvalid);
    task.close();
});

test('T-invalid-delay', 'delay 作为模式参数必须 > 0', () => {
    const isInvalid = (e: any) => e && e.code === 'MCALL_INVALID_OPTION';
    assert.throws(() => new Mcall({ delay: 0 }), isInvalid);
    assert.strictEqual(new Mcall({ delay: 50 }).stats().mode, 'delay');
});

test('T-pause-block', 'pause(block) 忽略入队：返回 false，无事件', async () => {
    const task = new Mcall({ delay: 50, maxWait: 0 });
    const events: string[] = [];
    task.on('run', () => { events.push('run'); });
    task.on('drop', () => { events.push('drop'); });
    task.pause('block');
    const ret = task.run(() => {});
    assert.strictEqual(ret, false);
    assert.strictEqual(task.size(), 0);
    await sleep(20);
    assert.deepStrictEqual(events, []);
    task.resume();
    task.close();
});

test('T-callable-api', '实例可调用；typeof function；instanceof Mcall；工厂等价', () => {
    const task = new Mcall();
    assert.strictEqual(typeof task, 'function');
    assert.strictEqual(task instanceof Mcall, true);
    const t2 = (Mcall as any)();
    assert.strictEqual(t2 instanceof Mcall, true);
    task.close();
    t2.close();
});

test('T-close-async', 'close() 不等运行中任务：强制 end → close，后续结果丢弃', async () => {
    const task = new Mcall({ delay: 30, maxWait: 0 });
    const seq: string[] = [];
    let doneAfterClose = false;
    task.on('end', () => { seq.push('end'); });
    task.on('close', () => { seq.push('close'); });
    task.on('execDone', () => { doneAfterClose = true; });
    task(() => new Promise<void>((r) => setTimeout(r, 200)));
    await sleep(60); // fn 已执行（30ms），未 settle（200ms）
    task.close();
    assert.deepStrictEqual(seq, ['end', 'close']);
    await sleep(220);
    assert.strictEqual(doneAfterClose, false);
});

test('T-no-onerror-async', '异步 reject 且未监听 onError：走 unhandledRejection', async () => {
    const task = new Mcall({ delay: 30, maxWait: 0 });
    const captured = captureNextAsyncError(800);
    task(() => Promise.reject(new Error('unhandled-boom')));
    const err: any = await captured;
    assert.strictEqual(err && err.message, 'unhandled-boom');
});

test('T-done-merge', '跨周期合并：只派发一次 end，done 只 resolve 一次', async () => {
    const task = new Mcall({ delay: 30, maxWait: 0 });
    let ends = 0;
    task.on('end', () => { ends += 1; });
    const p = task.done();
    task(() => new Promise<void>((r) => setTimeout(r, 100))); // 周期1：异步
    task.exec('end');                                          // 周期1 关窗，end 延后
    task(() => {});                                            // 周期2
    task.exec('end');                                          // 周期2 结束，合并等待
    await sleep(160);
    await p;
    assert.strictEqual(ends, 1);
});

test('T-lead-maxwait', 'leading + 持续调用：首条立即执行，硬截止执行末条', async () => {
    const task = new Mcall({ delay: 80, leading: true, maxWait: 120 });
    const out: number[] = [];
    task(() => { out.push(1); }); // leading
    task(() => { out.push(2); });
    await sleep(50);
    task(() => { out.push(3); });
    await sleep(200);
    assert.deepStrictEqual(out, [1, 3]);
});

test('T-drop-cleared', 'clear() 派发 drop(cleared)', () => {
    const task = new Mcall({ delay: 100, maxWait: 0 });
    const drops: string[] = [];
    task.on('drop', (e: any) => drops.push(e.result));
    task(() => {});
    task.clear();
    assert.deepStrictEqual(drops, ['cleared']);
    task.close();
});

test('T-drop-closed', 'close() 派发 drop(closed)', () => {
    const task = new Mcall({ delay: 100 });
    const drops: string[] = [];
    task.on('drop', (e: any) => drops.push(e.result));
    task(() => {});
    task.close();
    assert.deepStrictEqual(drops, ['closed']);
});

test('T-set-invalid', 'set() 校验失败：抛错、不 flush、pending 不变', () => {
    const task = new Mcall({ delay: 100, maxWait: 0 });
    let ends = 0;
    task.on('end', () => { ends += 1; });
    task(() => {});
    assert.throws(() => task.set({ delay: -1 }), (e: any) => e && e.code === 'MCALL_INVALID_OPTION');
    assert.strictEqual(ends, 0);
    assert.strictEqual(task.size(), 1);
    task.close();
});

test('T-pause-exec-end', 'paused 下 exec(end) 返回 paused，resume 时兑现', () => {
    const task = new Mcall({ delay: 100, maxWait: 0 });
    const out: number[] = [];
    task(() => { out.push(1); });
    task.pause();
    const ret = task.exec('end');
    assert.strictEqual(ret, 'paused');
    assert.deepStrictEqual(out, []);
    task.resume();
    assert.deepStrictEqual(out, [1]);
    task.close();
});

test('T-isPaused', 'pause / resume 切换 isPaused', () => {
    const task = new Mcall();
    assert.strictEqual(task.isPaused(), false);
    task.pause();
    assert.strictEqual(task.isPaused(), true);
    task.resume();
    assert.strictEqual(task.isPaused(), false);
    task.close();
});

