/**
 * `wait` 模式测试 · 契约来源 U-61…U-72 / P-05 #35–#39 / S-02 模式推断表 / S-18 结束语义
 *
 * 框架：test/support/runner.ts（file / test(id, title, call) / exports() / sleep / assert）
 */
import * as runner from './support/runner';

const { file, test, sleep } = runner;
const assert: typeof runner.assert = runner.assert;
const { Mcall } = runner.exports();

file('wait');

type Out = number[];
const mk = (out: Out, v: number) => () => { out.push(v); };

test('T-0kyz5w', '纯手动：exec() 消费、exec(end) 收尾', async () => {
    const task = new Mcall({ type: 'wait' });
    const out: Out = [];
    const drops: string[] = [];
    let ends = 0;
    task.on('drop', (e: any) => drops.push(e.result));
    task.on('end', () => { ends += 1; });
    task(mk(out, 1));
    task(mk(out, 2));
    assert.deepStrictEqual(drops, ['replaced-run']); // U-62：任务1 被替换
    task.exec();
    assert.deepStrictEqual(out, [2]);
    assert.strictEqual(ends, 0); // 只消费、不关窗
    task.exec({ type: 'end' });
    await sleep(10);
    assert.deepStrictEqual(out, [2]);
    assert.strictEqual(ends, 1);
});

test('T-incbo5', '{wait: 160} 兜底默认 cycle:run 随每次 run 重置；cycle:open 时不重置', async () => {
    const task = new Mcall({ wait: 160 });
    const out: Out = [];
    let ends = 0;
    task.on('end', () => { ends += 1; });
    task(mk(out, 1));
    await sleep(100);
    task(mk(out, 2)); // 默认 run 重置，兜底推到 t≈260
    assert.deepStrictEqual(out, []);
    await sleep(100); // t≈200 < 260：未到期（余量 ≥50ms）
    assert.deepStrictEqual(out, []);
    await sleep(120); // t≈320 > 260
    assert.deepStrictEqual(out, [2]);
    assert.strictEqual(ends, 1);

    // cycle:'open'：只从开窗起算，后续 run 不重置
    const once = new Mcall({ wait: 160, opt: { cycle: 'open' } });
    const out2: Out = [];
    let ends2 = 0;
    once.on('end', () => { ends2 += 1; });
    once(mk(out2, 1));
    await sleep(100);
    once(mk(out2, 2)); // 不重置，仍在 t≈160 到期
    assert.deepStrictEqual(out2, []);
    await sleep(120); // t≈220 > 160
    assert.deepStrictEqual(out2, [2]);
    assert.strictEqual(ends2, 1);
});

test('T-461hb2', 'leading: true 首条立即执行，仍靠 exec() 推进', async () => {
    const task = new Mcall({ type: 'wait', leading: true });
    const out: Out = [];
    task(mk(out, 1));
    assert.deepStrictEqual(out, [1]);
    task(mk(out, 2));
    assert.deepStrictEqual(out, [1]);
    task.exec();
    assert.deepStrictEqual(out, [1, 2]);
    task.exec('end');
});

test('T-y8jbp4', 'save 下 exec 监听指定序号', async () => {
    const task = new Mcall({ type: 'wait', opt: { pending: 'save' }, onExec: () => 1 });
    const out: string[] = [];
    const drops: string[] = [];
    task.on('drop', (e: any) => drops.push(e.result));
    task(() => out.push('A'));
    task(() => out.push('B'));
    task(() => out.push('C'));
    task.exec();
    assert.deepStrictEqual(out, ['B']);
    assert.deepStrictEqual(drops, ['replaced-exec', 'replaced-exec']);
    task.exec('end');
});

test('T-c96y2t', 'pause / resume：resume 走一次 exec 结算', async () => {
    const task = new Mcall({ type: 'wait' });
    const out: Out = [];
    task(mk(out, 1)); // 开窗
    task.pause();
    task(mk(out, 2)); // paused 下入队替换旧条目，resume 时结算
    task.resume();    // 结算 → 执行 2；无 shouldEnd → 窗口继续
    assert.deepStrictEqual(out, [2]);
    task.exec('end');
});

test('T-cd6wts', 'wait 与 maxWait 互斥、含 wait 的多主参数报错', () => {
    assert.throws(() => new Mcall({ wait: 5000, maxWait: 3000 }), (e: any) => e && e.code === 'MCALL_INVALID_OPTION');
    assert.throws(() => new Mcall({ delay: 100, wait: 5000 }), (e: any) => e && e.code === 'MCALL_INVALID_OPTION');
});

test('T-64fifm', 'done() 先挂后触发才 resolve', async () => {
    const task = new Mcall({ type: 'wait' });
    const p = task.done();
    task(mk([], 1));
    const raced = await Promise.race([p.then(() => 'done'), sleep(50).then(() => 'pending')]);
    assert.strictEqual(raced, 'pending'); // 显式 end 之前不 resolve
    task.exec('end');
    await p; // 不挂起
    assert.strictEqual(task.size(), 0);
    task.close();
});

test('T-wait-noop', '窗口已开、pending 为空：exec() no-op，不关窗', async () => {
    const task = new Mcall({ type: 'wait' });
    const out: Out = [];
    const events: string[] = [];
    task.on('exec', () => { events.push('exec'); });
    task.on('end', () => { events.push('end'); });
    task(mk(out, 1));
    task.exec(); // 消费 1，窗口继续
    assert.deepStrictEqual(out, [1]);
    assert.deepStrictEqual(events, ['exec']);
    assert.strictEqual(task.stats().windowOpen, true);
    const ret = task.exec(); // 无 pending：no-op
    assert.strictEqual(ret, undefined);
    assert.deepStrictEqual(events, ['exec']);
    assert.strictEqual(task.size(), 0);
    assert.strictEqual(task.stats().windowOpen, true);
    task.exec({ type: 'end' });
    await sleep(10);
    assert.deepStrictEqual(events, ['exec', 'end']);
    task.close();
});

test('T-wait-expire-empty', '兜底到期且无 pending：直接关窗派发 end', async () => {
    const task = new Mcall({ wait: 80 });
    const out: Out = [];
    let ends = 0;
    task.on('end', () => { ends += 1; });
    task(mk(out, 1)); // t=0 开窗并起算 80ms
    task.exec();      // 消费干净，计时不重置
    assert.deepStrictEqual(out, [1]);
    await sleep(140); // t≈140 > 80，留足触发余量
    assert.strictEqual(ends, 1);
    assert.strictEqual(task.stats().windowOpen, false);
    task.close();
});

test('T-wait-resume-open', 'pause 先于入队：resume 才开窗并起算兜底', async () => {
    const task = new Mcall({ wait: 150 });
    const out: Out = [];
    let ends = 0;
    task.on('end', () => { ends += 1; });
    task.pause();
    task(mk(out, 1)); // paused 下入队：不开窗
    assert.strictEqual(task.stats().windowOpen, false);
    assert.strictEqual(task.size(), 1);
    task.resume();    // 结算 → 执行 1；此前无窗口 → 开窗并 arm
    assert.deepStrictEqual(out, [1]);
    assert.strictEqual(task.stats().windowOpen, true);
    await sleep(80);  // t≈80 < 150
    assert.strictEqual(ends, 0);
    await sleep(120); // t≈200 > 150
    assert.strictEqual(ends, 1);
    assert.strictEqual(task.stats().windowOpen, false);
    task.close();
});

test('T-wait-close-pause', 'close() 穿透 pause：drop(closed) → end → close', () => {
    const task = new Mcall({ type: 'wait' });
    const seen: string[] = [];
    task(() => {});
    task.pause();
    task.on('drop', (e: any) => seen.push('drop:' + e.result));
    task.on('end', () => seen.push('end'));
    task.on('close', () => seen.push('close'));
    task.close();
    assert.deepStrictEqual(seen, ['drop:closed', 'end', 'close']);
    assert.strictEqual(task.isClosed(), true);
});

test('T-wait-false-exec', 'onExec 返回 false：exec(end) 返回 false，仍关窗 end', async () => {
    const task = new Mcall({ type: 'wait', onExec: () => false });
    const out: Out = [];
    const drops: string[] = [];
    let ends = 0;
    task.on('drop', (e: any) => drops.push(e.result));
    task.on('end', () => { ends += 1; });
    task(mk(out, 1));
    const ret = task.exec({ type: 'end' });
    assert.strictEqual(ret, false);
    assert.deepStrictEqual(out, []);
    assert.deepStrictEqual(drops, ['false-exec']);
    await sleep(10);
    assert.strictEqual(ends, 1);
    task.close();
});

test('T-wait-save-default', 'save 无 exec 监听：执行末条，其余 drop(replaced-run)', () => {
    const task = new Mcall({ type: 'wait', opt: { pending: 'save' } });
    const out: Out = [];
    const drops: string[] = [];
    task.on('drop', (e: any) => drops.push(e.result));
    task(mk(out, 1));
    task(mk(out, 2));
    task(mk(out, 3));
    assert.strictEqual(task.size(), 3);
    task.exec(); // 无监听 → 默认执行末条
    assert.deepStrictEqual(out, [3]);
    assert.deepStrictEqual(drops, ['replaced-run', 'replaced-run']);
    assert.strictEqual(task.size(), 0);
    task.exec('end');
});

test('T-wait-params', 'wait 参数：合法形态与非法组合全集', () => {
    const isInvalid = (e: any) => e && e.code === 'MCALL_INVALID_OPTION';
    assert.strictEqual(new Mcall({ wait: 0 }).stats().mode, 'wait');
    assert.strictEqual(new Mcall({ type: 'wait', wait: 1000 }).stats().mode, 'wait');
    assert.strictEqual(new Mcall({ type: 'wait', maxWait: 5000 }).stats().mode, 'wait');
    assert.strictEqual(new Mcall({ type: 'wait' }).stats().mode, 'wait');
    assert.throws(() => new Mcall({ wait: 5000, maxWait: 3000 }), isInvalid);
    assert.throws(() => new Mcall({ delay: 100, wait: 5000 }), isInvalid);
    assert.throws(() => new Mcall({ num: 2, wait: 100 }), isInvalid);
    assert.throws(() => new Mcall({ gap: 100, wait: 100 }), isInvalid);
    assert.throws(() => new Mcall({ batch: 2, wait: 100 }), isInvalid);
    assert.throws(() => new Mcall({ delay: 1, num: 1, wait: 1 }), isInvalid);
    assert.throws(() => new Mcall({ type: 'wait', num: 2 }), isInvalid);
    assert.throws(() => new Mcall({ wait: -1 }), isInvalid);
});

test('T-wait-zero', '{wait: 0} 关闭兜底：不自动执行，窗口保持开启', async () => {
    const task = new Mcall({ wait: 0 });
    const out: Out = [];
    let ends = 0;
    task.on('end', () => { ends += 1; });
    task(mk(out, 1));
    await sleep(80);
    assert.deepStrictEqual(out, []);
    assert.strictEqual(ends, 0);
    assert.strictEqual(task.stats().windowOpen, true);
    task.exec('end');
    assert.deepStrictEqual(out, [1]);
    await sleep(10);
    assert.strictEqual(ends, 1);
    task.close();
});

test('T-wait-evt-order', '默认事件顺序：run → run → drop → exec → execAfter → execDone → end', async () => {
    const task = new Mcall({ type: 'wait' });
    const seq: string[] = [];
    task.on('run', () => seq.push('run'));
    task.on('drop', (e: any) => seq.push('drop:' + e.result));
    task.on('exec', () => { seq.push('exec'); });
    task.on('execAfter', () => seq.push('execAfter'));
    task.on('execDone', () => seq.push('execDone'));
    task.on('end', () => seq.push('end'));
    task(() => 1);
    task(() => 2);
    task.exec('end');
    await sleep(10);
    assert.deepStrictEqual(seq, ['run', 'run', 'drop:replaced-run', 'exec', 'execAfter', 'execDone', 'end']);
    task.close();
});

test('T-wait-async-end', '异步未 settle：end 延后，done() 随 settle resolve', async () => {
    const task = new Mcall({ type: 'wait' });
    let settled = false;
    let ends = 0;
    task.on('end', () => { ends += 1; });
    const p = task.done();
    task(() => new Promise<void>((r) => setTimeout(() => { settled = true; r(); }, 80)));
    task.exec('end');
    await sleep(20);
    assert.strictEqual(settled, false);
    assert.strictEqual(ends, 0); // 客观事实不可绕过
    await p;
    assert.strictEqual(ends, 1);
    task.close();
});

test('T-wait-cancel-clear', 'cancel 命中 drop(cancelled) 且不关窗；clear() 显式必达 end', async () => {
    const task = new Mcall({ type: 'wait' });
    const drops: string[] = [];
    let ends = 0;
    const fn = () => {};
    task.on('drop', (e: any) => drops.push(e.result));
    task.on('end', () => { ends += 1; });
    task(fn);
    assert.strictEqual(task.cancel(fn), true);
    assert.deepStrictEqual(drops, ['cancelled']);
    assert.strictEqual(ends, 0); // 取消不关窗
    assert.strictEqual(task.stats().windowOpen, true);
    assert.strictEqual(task.exec(), undefined);
    task.clear();
    await sleep(10);
    assert.strictEqual(ends, 1);
    assert.strictEqual(task.stats().windowOpen, false);
    task.close();
});

test('T-wait-lead-save', 'leading + save：首条立即消费，后续追加，结算执行末条', () => {
    const task = new Mcall({ type: 'wait', leading: true, opt: { pending: 'save' } });
    const out: Out = [];
    const drops: string[] = [];
    task.on('drop', (e: any) => drops.push(e.result));
    task(mk(out, 1)); // leading：立即执行
    task(mk(out, 2));
    task(mk(out, 3));
    assert.deepStrictEqual(out, [1]);
    assert.strictEqual(task.size(), 2);
    task.exec();
    assert.deepStrictEqual(out, [1, 3]);
    assert.deepStrictEqual(drops, ['replaced-run']);
    task.exec('end');
});

test('T-wait-paused-empty-end', "paused 下 exec('end') 无 pending：resume 兑现 end", async () => {
    const task = new Mcall({ type: 'wait' });
    const out: Out = [];
    let ends = 0;
    task.on('end', () => { ends += 1; });
    task.pause();
    assert.strictEqual(task.exec('end'), 'paused');
    assert.deepStrictEqual(out, []);
    assert.strictEqual(ends, 0);
    task.resume();
    await sleep(10);
    assert.strictEqual(ends, 1); // 显式指令必达
    assert.strictEqual(task.isPaused(), false);
    task.close();
});

test('T-wait-set-flush', 'set()：先按旧参数 flush 并 end，新参数从下一窗口生效', async () => {
    const task = new Mcall({ type: 'wait' });
    const out: Out = [];
    let ends = 0;
    task.on('end', () => { ends += 1; });
    task(mk(out, 1));
    task(mk(out, 2));
    task.set({ maxWait: 150 }); // flush：执行 2 并派发 end
    assert.deepStrictEqual(out, [2]);
    await sleep(10);
    assert.strictEqual(ends, 1);
    task(mk(out, 3));           // 新窗口：兜底 150ms
    await sleep(90);
    assert.deepStrictEqual(out, [2]);
    await sleep(120);           // t≈210 > 150
    assert.deepStrictEqual(out, [2, 3]);
    assert.strictEqual(ends, 2);
    task.close();
});

test('T-wait-close-after-end', "exec('end') 后 close()：强制再派发一次 end 再 close", () => {
    const task = new Mcall({ type: 'wait' });
    const seq: string[] = [];
    task.on('end', () => seq.push('end'));
    task.on('close', () => seq.push('close'));
    task(mk([], 1));
    task.exec('end');
    assert.deepStrictEqual(seq, ['end']);
    task.close();
    assert.deepStrictEqual(seq, ['end', 'end', 'close']);
    assert.strictEqual(task.isClosed(), true);
});
