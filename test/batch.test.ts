/**
 * `batch` 模式测试 · 契约来源 U-24…U-36 / P-05 #18–#25 / S-16 batch API 限制
 *
 * 框架：test/support/runner.ts（file / test(id, title, call) / exports() / sleep / captureNextAsyncError / assert）
 */
import * as runner from './support/runner';

const { file, test, sleep, captureNextAsyncError } = runner;
const assert: typeof runner.assert = runner.assert;
const { Mcall } = runner.exports();

file('batch');

test('T-ns43qu', '并发限流：占用槽位不超过 batch，其余排队', async () => {
    const task = new Mcall({ batch: 2 });
    const order: string[] = [];
    const drops: string[] = [];
    let active = 0;
    let maxActive = 0;
    const job = (tag: string, ms: number) => () => new Promise<void>((r) => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        order.push(tag);
        setTimeout(() => { active -= 1; r(); }, ms);
    });
    task.on('drop', (e: any) => drops.push(e.result));
    task(job('a', 80));
    task(job('b', 80));
    task(job('c', 40));
    assert.strictEqual(task.stats().active, 2);
    assert.strictEqual(task.size(), 1);
    await sleep(220);
    assert.deepStrictEqual(order, ['a', 'b', 'c']);
    assert.strictEqual(maxActive, 2);
    assert.deepStrictEqual(drops, []); // batch 无 latest-wins，不应出现 replaced-run
    task.close();
});

test('T-2ikzbw', '超时释放槽位、不终止函数、不派发 execDone；超时错误计入 end.errors', async () => {
    const task = new Mcall({ batch: 1, maxWait: 60 });
    const out: string[] = [];
    const doneFns: string[] = [];
    const errs: any[] = [];
    let endErrors: unknown[] | undefined;
    let slowSettled = 0;
    const slow = () => new Promise<void>((r) => setTimeout(() => { slowSettled += 1; r(); }, 160));
    const quick = () => { out.push('quick'); };
    task.on('error', (e: any) => errs.push(e));
    task.on('end', (e: any) => { if (e.errors) endErrors = e.errors; });
    task.on('execDone', (e: any) => { doneFns.push(e.fn === slow ? 'slow' : 'quick'); });
    task(slow);
    task(quick);
    await sleep(120); // slow 于 60 超时，quick 已执行
    assert.strictEqual(errs.length, 1);
    assert.strictEqual(errs[0].error && errs[0].error.code, 'MCALL_TIMEOUT');
    assert.strictEqual(errs[0].fn, slow);
    assert.ok(Array.isArray(endErrors));
    assert.strictEqual((endErrors as unknown[]).length, 1);
    assert.strictEqual(((endErrors as unknown[])[0] as any).code, 'MCALL_TIMEOUT');
    assert.deepStrictEqual(out, ['quick']);      // 槽位已释放：quick 真正执行
    assert.deepStrictEqual(doneFns, ['quick']);
    assert.strictEqual(slowSettled, 0);
    await sleep(100); // slow 于 160 settle，已被丢弃
    assert.strictEqual(slowSettled, 1);
    assert.deepStrictEqual(doneFns, ['quick']);
    task.close();
});

test('T-muq3rc', 'done() 等整批结束（不含超时任务）', async () => {
    const task = new Mcall({ batch: 1, maxWait: 100 });
    const p = task.done();
    task(() => new Promise<void>((r) => setTimeout(r, 250))); // 超时任务
    task(() => {});                                            // 快速任务
    const start = Date.now();
    await p;
    const elapsed = Date.now() - start;
    assert.ok(elapsed >= 90 && elapsed < 200, `elapsed=${elapsed}`);
    task.close();
});

test('T-t0om6t', '单任务失败不中断队列，end.errors 汇总', async () => {
    const task = new Mcall({ batch: 2 });
    const out: string[] = [];
    const collected: unknown[] = [];
    task.on('error', () => {});
    task.on('end', (e: any) => { if (e.errors) collected.push(...e.errors); });
    task(() => { throw new Error('sync'); });
    task(() => { out.push('ok'); });
    await sleep(80);
    assert.deepStrictEqual(out, ['ok']);
    assert.strictEqual(collected.length, 1); // 跨 end 累积：一次或两次 end 均可
    assert.strictEqual((collected[0] as Error).message, 'sync');
    task.close();
});

test('T-60zsc2', 'pause 只停调度，running 继续；暂停期仍接受入队；resume 后取下一个', async () => {
    const task = new Mcall({ batch: 1 });
    const out: string[] = [];
    let ends = 0;
    task.on('end', () => { ends += 1; });
    task(() => new Promise<void>((r) => setTimeout(() => { out.push('a'); r(); }, 60)));
    task(() => { out.push('b'); });
    task.pause();
    const accepted = task(() => { out.push('c'); }); // 普通 pause 仍接受入队，只是不调度
    assert.strictEqual(accepted, true);
    assert.strictEqual(task.size(), 2);
    await sleep(120); // a 完成，b / c 未被调度
    assert.deepStrictEqual(out, ['a']);
    assert.strictEqual(ends, 0);
    task.resume();
    await sleep(30);
    assert.deepStrictEqual(out, ['a', 'b', 'c']);
    assert.strictEqual(ends, 1);
    task.close();
});

test('T-o4njrj', 'cancel 只取消同引用 pending，运行中不受影响', async () => {
    const task = new Mcall({ batch: 1 });
    const drops: string[] = [];
    let runs = 0;
    let ends = 0;
    const fn = () => { runs += 1; };
    task.on('drop', (e: any) => drops.push(e.result));
    task.on('end', () => { ends += 1; });
    task(() => new Promise<void>((r) => setTimeout(r, 80))); // running
    task(fn);
    task(fn);
    task.cancel(fn);
    assert.strictEqual(task.size(), 0);
    assert.deepStrictEqual(drops, ['cancelled', 'cancelled']);
    await sleep(140);
    assert.strictEqual(runs, 0);
    assert.strictEqual(ends, 1); // 队列空且 active == 0 → end
    task.close();
});

test('T-3n5bcq', 'set({batch}) 立即生效、不 flush、无 end：新并发上限从下一次调度起生效', async () => {
    const task = new Mcall({ batch: 2, maxWait: 500 });
    const started: string[] = [];
    let ends = 0;
    const job = (tag: string, ms: number) => () => {
        started.push(tag);
        return new Promise<void>((r) => { setTimeout(r, ms); });
    };
    task.on('end', () => { ends += 1; });
    task(job('a', 100));
    task(job('b', 100));
    task(job('c', 120));
    task(job('d', 0));
    task.set({ batch: 1 });
    assert.strictEqual(ends, 0); // 不 flush、不派发 end
    await sleep(170);            // a / b 于 100 settle；batch=1 下只取 c
    assert.deepStrictEqual(started, ['a', 'b', 'c']);  // d 尚未调度
    await sleep(120);            // c 于 220 settle，之后取 d
    assert.deepStrictEqual(started, ['a', 'b', 'c', 'd']);
    assert.strictEqual(ends, 1);
    task.close();
});

test('T-set-maxwait', 'set({maxWait}) 不重设已运行任务的超时计时器', async () => {
    const task = new Mcall({ batch: 2, maxWait: 500 });
    const codes: string[] = [];
    task.on('error', (e: any) => codes.push(e.error && e.error.code));
    task(() => new Promise<void>((r) => setTimeout(r, 100)));
    task(() => new Promise<void>((r) => setTimeout(r, 100)));
    task.set({ maxWait: 20 });
    await sleep(80);  // 若被重设为 20ms，此时已超时
    assert.deepStrictEqual(codes, []);
    await sleep(60);  // 100ms settle
    task.close();
});

test('T-nrj7m6', 'exec() 抛 MCALL_BATCH_EXEC_UNSUPPORTED，leading 非法', () => {
    const task = new Mcall({ batch: 1 });
    assert.throws(() => task.exec(), (e: any) => e && e.code === 'MCALL_BATCH_EXEC_UNSUPPORTED');
    assert.throws(() => new Mcall({ batch: 1, leading: true } as any),
        (e: any) => e && e.code === 'MCALL_INVALID_OPTION');
    task.close();
});

test('T-done-noreject', 'done() 永不 reject：任务失败后 await done() 正常 resolve', async () => {
    const task = new Mcall({ batch: 1 });
    task.on('error', () => {});
    const p = task.done();
    task(() => { throw new Error('boom'); });
    let resolved = false;
    await p.then(() => { resolved = true; });
    assert.strictEqual(resolved, true);
});

test('T-pause-timeout', '暂停期单任务超时照常 MCALL_TIMEOUT：释放槽位但不调度', async () => {
    const task = new Mcall({ batch: 1, maxWait: 60 });
    const out: string[] = [];
    const codes: string[] = [];
    let slowSettled = 0;
    task.on('error', (e: any) => codes.push(e.error && e.error.code));
    task(() => new Promise<void>((r) => setTimeout(() => { slowSettled += 1; r(); }, 140)));
    task(() => { out.push('next'); });
    task.pause();
    await sleep(100); // 60ms 超时，槽位释放；暂停中不调度 next
    assert.deepStrictEqual(codes, ['MCALL_TIMEOUT']);
    assert.deepStrictEqual(out, []);
    assert.strictEqual(task.size(), 1);
    task.resume();
    await sleep(20);
    assert.deepStrictEqual(out, ['next']);
    await sleep(80);  // slow 于 140 settle，结果静默丢弃
    assert.strictEqual(slowSettled, 1);
    assert.deepStrictEqual(out, ['next']);
    task.close();
});

test('T-clear', 'clear()：逐条 drop(cleared)、running 继续、settle 后 end；空闲 clear 也 end', async () => {
    const task = new Mcall({ batch: 1 });
    const out: string[] = [];
    const drops: string[] = [];
    let ends = 0;
    task.on('drop', (e: any) => drops.push(e.result));
    task.on('end', () => { ends += 1; });
    task(() => new Promise<void>((r) => setTimeout(() => { out.push('running'); r(); }, 60)));
    task(() => { out.push('q1'); });
    task(() => { out.push('q2'); });
    task.clear();
    assert.strictEqual(task.size(), 0);
    assert.deepStrictEqual(drops, ['cleared', 'cleared']);
    assert.strictEqual(ends, 0); // running 未 settle
    await sleep(90);
    assert.deepStrictEqual(out, ['running']);
    assert.strictEqual(ends, 1);
    task.clear(); // 空闲实例：显式指令必达
    assert.strictEqual(ends, 2);
    task.close();
});

test('T-close', 'close()：逐条 drop(closed) → 不等 running 强制 end → close；幂等', async () => {
    const task = new Mcall({ batch: 1 });
    const seq: string[] = [];
    const drops: string[] = [];
    let execDones = 0;
    let slowSettled = 0;
    task.on('drop', (e: any) => drops.push(e.result));
    task.on('end', () => seq.push('end'));
    task.on('close', () => seq.push('close'));
    task.on('execDone', () => { execDones += 1; });
    task(() => new Promise<void>((r) => setTimeout(() => { slowSettled += 1; r(); }, 120)));
    task(() => {});
    task(() => {});
    task.close();
    assert.deepStrictEqual(drops, ['closed', 'closed']);
    assert.deepStrictEqual(seq, ['end', 'close']);
    assert.strictEqual(task.isClosed(), true);
    task.close(); // 幂等：不重复派发
    assert.deepStrictEqual(seq, ['end', 'close']);
    assert.strictEqual(execDones, 0);
    await sleep(160);
    assert.strictEqual(slowSettled, 1);
    assert.strictEqual(execDones, 0); // 关闭后 settle 静默丢弃
});

test('T-onend-reentry', 'onEnd 中直接入队抛 MCALL_REENTRANT，next() 安全开启新一轮', async () => {
    const task = new Mcall({ batch: 1 });
    const out: string[] = [];
    let code = '';
    let ends = 0;
    task.on('end', () => {
        ends += 1;
        if (ends > 1) return;
        try { task(() => { out.push('bad'); }); } catch (e: any) { code = e && e.code; }
        task.next(() => { out.push('next'); });
    });
    task(() => { out.push('first'); });
    await sleep(40);
    assert.strictEqual(code, 'MCALL_REENTRANT');
    assert.deepStrictEqual(out, ['first', 'next']);
    assert.strictEqual(ends, 2);
    task.close();
});

test('T-close-callback', 'close 回调中仅 isClosed / close 可用；next() 抛错', () => {
    const task = new Mcall({ batch: 1 });
    let closedSeen = false;
    let nextThrew = false;
    let closeAllowed = false;
    task.on('close', () => {
        closedSeen = task.isClosed();
        try { task.next(() => {}); } catch { nextThrew = true; }
        try { task.close(); closeAllowed = true; } catch { closeAllowed = false; }
    });
    task(() => {});
    task.close();
    assert.strictEqual(closedSeen, true);
    assert.strictEqual(nextThrew, true);
    assert.strictEqual(closeAllowed, true);
});

test('T-next-closed-drop', '已排队的 next() 微任务遇 closed 静默丢弃', async () => {
    const task = new Mcall({ batch: 1 });
    const out: string[] = [];
    let errors = 0;
    task.on('error', () => { errors += 1; });
    task.next(() => { out.push('x'); });
    task.close();
    await sleep(10);
    assert.deepStrictEqual(out, []);
    assert.strictEqual(errors, 0);
});

test('T-async-reject', '异步 reject：onError 实时、end.errors 汇总、done() resolve', async () => {
    const task = new Mcall({ batch: 1 });
    const seq: string[] = [];
    let endErrors: unknown[] | undefined;
    task.on('error', (e: any) => seq.push(e.error && e.error.message));
    task.on('end', (e: any) => { endErrors = e.errors; });
    const p = task.done();
    task(() => new Promise<void>((_, rej) => setTimeout(() => rej(new Error('async')), 30)));
    await p;
    assert.deepStrictEqual(seq, ['async']);
    assert.ok(Array.isArray(endErrors));
    assert.strictEqual((endErrors as unknown[]).length, 1);
    assert.strictEqual(((endErrors as unknown[])[0] as Error).message, 'async');
    task.close();
});

test('T-no-onerror-aggregate', '无 onError：batch 在 end 后异步抛出 AggregateError（原始错误）', async () => {
    const task = new Mcall({ batch: 2 });
    const captured = captureNextAsyncError(800);
    const e1 = new Error('one');
    const e2 = new Error('two');
    task(() => new Promise<void>((_, rej) => setTimeout(() => rej(e1), 20)));
    task(() => new Promise<void>((_, rej) => setTimeout(() => rej(e2), 40)));
    const err: any = await captured;
    assert.strictEqual(err && err.name, 'AggregateError');
    assert.deepStrictEqual(err.errors, [e1, e2]);
    task.close();
});

test('T-params', 'batch 值非法、set() 校验失败均抛 MCALL_INVALID_OPTION 且不改状态', async () => {
    const isInvalid = (e: any) => e && e.code === 'MCALL_INVALID_OPTION';
    [0, -1, 1.5, 'x'].forEach((bad) => {
        assert.throws(() => new Mcall({ batch: bad as any }), isInvalid);
    });
    const task = new Mcall({ batch: 1 });
    task(() => new Promise<void>((r) => setTimeout(r, 40)));
    task(() => {});
    assert.strictEqual(task.size(), 1);
    assert.throws(() => task.set({ batch: 0 }), isInvalid);
    assert.strictEqual(task.size(), 1);
    assert.throws(() => task.set({ type: 'delay' } as any), isInvalid);
    assert.strictEqual(task.size(), 1);
    await sleep(60);
    task.close();
});

test('T-stats', 'batch 观测：windowOpen = pending + active > 0，size = pending，快照独立', async () => {
    const task = new Mcall({ batch: 1 });
    let s = task.stats();
    assert.strictEqual(s.windowOpen, false);
    assert.strictEqual(s.pending, 0);
    task(() => new Promise<void>((r) => setTimeout(r, 50)));
    task(() => {});
    s = task.stats();
    assert.strictEqual(s.pending, 1);
    assert.strictEqual(s.active, 1);
    assert.strictEqual(s.windowOpen, true);
    assert.strictEqual(task.size(), s.pending);
    assert.notStrictEqual(task.stats(), s);
    await sleep(80);
    assert.strictEqual(task.stats().windowOpen, false);
    assert.strictEqual(task.size(), 0);
    task.close();
});

test('T-pending-ignored', 'batch 下 opt.pending / opt.cycle 不生效：save 也按 FIFO 全部执行', async () => {
    const task = new Mcall({ batch: 1, opt: { pending: 'save', cycle: 'open' } });
    const out: string[] = [];
    const drops: string[] = [];
    task.on('drop', (e: any) => drops.push(e.result));
    task(() => new Promise<void>((r) => setTimeout(() => { out.push('a'); r(); }, 20)));
    task(() => { out.push('b'); });
    task(() => { out.push('c'); });
    assert.strictEqual(task.size(), 2);
    await sleep(50);
    assert.deepStrictEqual(out, ['a', 'b', 'c']);
    assert.deepStrictEqual(drops, []);
    task.close();
});

test('T-maxwait-off', 'maxWait: 0 关闭单任务超时：慢任务不产生 MCALL_TIMEOUT', async () => {
    const task = new Mcall({ batch: 1, maxWait: 0 });
    const codes: string[] = [];
    let settled = 0;
    task.on('error', (e: any) => codes.push(e.error && e.error.code));
    task(() => new Promise<void>((r) => setTimeout(() => { settled += 1; r(); }, 120)));
    await sleep(160);
    assert.deepStrictEqual(codes, []);
    assert.strictEqual(settled, 1);
    task.close();
});

test('T-batch-evt-order', 'batch 事件顺序：run → execAfter → execDone → end → end（close 强制）→ close（无 exec）', async () => {
    const task = new Mcall({ batch: 1 });
    const seq: string[] = [];
    (['run', 'exec', 'execAfter', 'execDone', 'end', 'close'] as const).forEach((n) => {
        task.on(n as any, (e: any) => { seq.push(e.type); });
    });
    const p = task.done();
    task(() => 1);
    await p;
    task.close(); // 自然 end 之后 close 仍会强制再派发一次 end
    assert.deepStrictEqual(seq, ['run', 'execAfter', 'execDone', 'end', 'end', 'close']);
});
