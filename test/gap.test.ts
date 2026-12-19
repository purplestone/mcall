/**
 * `gap` 模式测试 · 契约来源 U-49…U-60 / P-05 #31–#34 / S-05 计时器重置 / S-13 drop 值 / S-18 结束语义 / S-21 stats
 *
 * 框架：test/support/runner.ts（file / test(id, title, call) / exports() / sleep / assert）
 */
import * as runner from './support/runner';

const { file, test, sleep } = runner;
const assert: typeof runner.assert = runner.assert;
const { Mcall } = runner.exports();

file('gap');

type Out = number[];
const mk = (out: Out, v: number) => () => { out.push(v); };

test('T-3lehot', '基础节流：首条立即执行，周期末执行末条', async () => {
    const task = new Mcall({ gap: 100 });
    const out: Out = [];
    const drops: string[] = [];
    let ends = 0;
    task.on('drop', (e: any) => drops.push(e.result));
    task.on('end', () => { ends += 1; });
    task(mk(out, 1)); // t=0 立即
    task(mk(out, 2));
    task(mk(out, 3)); // 2 被 3 替换 → drop(replaced-run)
    assert.deepStrictEqual(out, [1]);
    assert.strictEqual(task.size(), 1);
    assert.deepStrictEqual(drops, ['replaced-run']);
    await sleep(140);
    assert.deepStrictEqual(out, [1, 3]);
    assert.strictEqual(ends, 1);
});

test('T-9xx2ek', 'leading: false —— 首条等周期末执行', async () => {
    const task = new Mcall({ gap: 100, leading: false });
    const out: Out = [];
    task(mk(out, 1));
    assert.deepStrictEqual(out, []);
    await sleep(140);
    assert.deepStrictEqual(out, [1]);
});

test('T-5wtq69', '周期计时不因后续 run 重置', async () => {
    const task = new Mcall({ gap: 120 });
    const out: Out = [];
    task(mk(out, 1)); // t=0 执行
    await sleep(50);
    task(mk(out, 2)); // t=50
    await sleep(50);
    task(mk(out, 3)); // t=100
    await sleep(40);  // t=140：周期已于 120 到期
    assert.deepStrictEqual(out, [1, 3]);
});

test('T-k1hehy', 'exec() 不关窗、不重置周期', async () => {
    const task = new Mcall({ gap: 300 });
    const out: Out = [];
    let ends = 0;
    task.on('end', () => { ends += 1; });
    task(mk(out, 1)); // t=0 执行
    task(mk(out, 2));
    await sleep(150);
    task.exec();      // t≈150 立即执行 2；周期不重置，仍在 t≈300 到期
    assert.deepStrictEqual(out, [1, 2]);
    assert.strictEqual(ends, 0);
    await sleep(100); // t≈250：正确实现尚未到期
    assert.strictEqual(ends, 0);
    await sleep(120); // t≈370：原周期 300 已到期（若被 exec 重置则为 450）
    assert.strictEqual(ends, 1);
    task.close();
});

test('T-l51lxg', 'pause 下周期到期只记 shouldEnd，resume 兑现', async () => {
    const task = new Mcall({ gap: 100 });
    const out: Out = [];
    let ends = 0;
    task.on('end', () => { ends += 1; });
    task(mk(out, 1)); // t=0 执行
    task(mk(out, 2));
    task.pause();
    await sleep(140); // 周期到期：只记 shouldEnd
    assert.deepStrictEqual(out, [1]);
    assert.strictEqual(ends, 0); // 未关窗
    task.resume();
    assert.deepStrictEqual(out, [1, 2]);
    await sleep(10);
    assert.strictEqual(ends, 1);
});

test('T-gmaevi', 'gap 不支持 maxWait，传入报错', () => {
    assert.throws(() => new Mcall({ gap: 100, maxWait: 100 }), (e: any) => e && e.code === 'MCALL_INVALID_OPTION');
});

test('T-8stcpi', 'gap 作为模式参数必须 > 0', () => {
    assert.throws(() => new Mcall({ gap: 0 }), (e: any) => e && e.code === 'MCALL_INVALID_OPTION');
    assert.throws(() => new Mcall({ gap: -100 }), (e: any) => e && e.code === 'MCALL_INVALID_OPTION');
});

test('T-gap01', "exec('end') 关窗并派发 end；无 pending 的空周期同样必达", async () => {
    const task = new Mcall({ gap: 100, leading: false });
    const out: Out = [];
    let ends = 0;
    task.on('end', () => { ends += 1; });
    task(mk(out, 1));
    const ret = task.exec({ type: 'end' }) as any;
    assert.deepStrictEqual(out, [1]);
    assert.strictEqual(ret && ret.type, 'execAfter');
    await sleep(20);
    assert.strictEqual(ends, 1);
    task.exec({ type: 'end' }); // 空周期显式必达
    await sleep(20);
    assert.strictEqual(ends, 2);
    task.close();
});

test('T-gap02', 'clear() 关窗 → drop(cleared) → end，关窗后周期不再产生 end', async () => {
    const task = new Mcall({ gap: 100 });
    const out: Out = [];
    let drops = 0;
    let ends = 0;
    task.on('drop', (e: any) => { if (e.result === 'cleared') drops += 1; });
    task.on('end', () => { ends += 1; });
    task(mk(out, 1)); // leading 执行
    task(mk(out, 2)); // 待执行
    task.clear();
    assert.deepStrictEqual(out, [1]);
    assert.strictEqual(drops, 1);
    assert.strictEqual(ends, 1);
    await sleep(160); // 原周期 100 已过，无迟到 end
    assert.strictEqual(ends, 1);
    task.close();
});

test('T-gap03', 'cancel() 不重置周期、不关窗：到期关窗后才 end', async () => {
    const task = new Mcall({ gap: 300 });
    const out: Out = [];
    const fn = mk(out, 9);
    let drops = 0;
    let ends = 0;
    task.on('drop', (e: any) => { if (e.result === 'cancelled') drops += 1; });
    task.on('end', () => { ends += 1; });
    task(mk(out, 1)); // t=0 执行
    task(fn);         // 待执行
    await sleep(100);
    task.cancel(fn);  // t≈100 命中，不重置周期
    assert.strictEqual(drops, 1);
    assert.strictEqual(task.size(), 0);
    await sleep(100); // t≈200：原周期未到期
    assert.strictEqual(ends, 0);
    await sleep(150); // t≈350：原周期 300 已到期（若被 cancel 重置则为 400）
    assert.strictEqual(ends, 1);
    assert.deepStrictEqual(out, [1]);
    task.close();
});

test('T-gap04', 'close() → drop(closed) → 强制 end → close，计时器停止', async () => {
    const task = new Mcall({ gap: 100, leading: false });
    const out: Out = [];
    const seen: string[] = [];
    task.on('drop', (e: any) => { if (e.result === 'closed') seen.push('drop'); });
    task.on('end', () => seen.push('end'));
    task.on('close', () => seen.push('close'));
    task(mk(out, 1));
    task.close();
    assert.deepStrictEqual(out, []);
    assert.deepStrictEqual(seen, ['drop', 'end', 'close']);
    assert.strictEqual(task.isClosed(), true);
    await sleep(220); // 原周期 100ms 已过，无迟到 end
    assert.strictEqual(seen.length, 3);
});

test('T-gap05', '{delay, gap} 推断为 delay 模式（maxWait = gap），不是 gap 模式', async () => {
    const task = new Mcall({ delay: 100, gap: 200 });
    const out: Out = [];
    assert.strictEqual(task.stats().mode, 'delay');
    task(mk(out, 1));
    assert.deepStrictEqual(out, []); // delay 默认 leading=false
    await sleep(150);
    assert.deepStrictEqual(out, [1]);
    task.close();
});

test('T-gap06', 'leading: false 下多次 run 互相替换，周期末只执行最后一条', async () => {
    const task = new Mcall({ gap: 150, leading: false });
    const out: Out = [];
    const drops: string[] = [];
    task.on('drop', (e: any) => drops.push(e.result));
    task(mk(out, 1));
    task(mk(out, 2));
    task(mk(out, 3));
    assert.deepStrictEqual(out, []);
    assert.strictEqual(task.size(), 1);
    assert.deepStrictEqual(drops, ['replaced-run', 'replaced-run']);
    await sleep(200);
    assert.deepStrictEqual(out, [3]);
    task.close();
});

test('T-gap07', '高频持续调用：每周期只执行末条，周期不被后续 run 重置', async () => {
    const task = new Mcall({ gap: 150 });
    const out: Out = [];
    for (let i = 1; i <= 5; i += 1) {
        task(mk(out, i));
        await sleep(20);
    }
    await sleep(100); // t≈200：周期 150 已到期，输出首条与末条
    assert.deepStrictEqual(out, [1, 5]);
    task.close();
});

test('T-gap08', 'exec() 无 pending：no-op，返回 undefined，不派发事件', () => {
    const task = new Mcall({ gap: 100 });
    const events: string[] = [];
    task.on('exec', () => { events.push('exec'); });
    task.on('end', () => events.push('end'));
    assert.strictEqual(task.exec(), undefined);
    assert.deepStrictEqual(events, []);
    assert.strictEqual(task.size(), 0);
    task.close();
});

test('T-gap09', "{type:'gap'} 省略 gap 取默认 200，leading 默认 true", async () => {
    const task = new Mcall({ type: 'gap' });
    const out: Out = [];
    assert.strictEqual(task.stats().mode, 'gap');
    task(mk(out, 1)); // leading 默认 true：立即执行
    assert.deepStrictEqual(out, [1]);
    task(mk(out, 2));
    await sleep(150); // t≈150 < 200
    assert.deepStrictEqual(out, [1]);
    await sleep(100); // t≈250 > 200
    assert.deepStrictEqual(out, [1, 2]);
    task.close();
});

test('T-gap10', 'set() 先按旧参数 flush 并 end，新参数从下一周期生效', async () => {
    const task = new Mcall({ gap: 150 });
    const out: Out = [];
    let ends = 0;
    task.on('end', () => { ends += 1; });
    task(mk(out, 1)); // leading 执行
    task(mk(out, 2)); // 待执行
    task.set({ gap: 50 });
    assert.deepStrictEqual(out, [1, 2]); // flush 执行 2
    await sleep(10);
    assert.strictEqual(ends, 1);
    task(mk(out, 3)); // 新周期 gap=50，leading 默认 true：立即执行
    assert.deepStrictEqual(out, [1, 2, 3]);
    await sleep(100); // 新周期 50ms 到期：无 pending → 关窗 → end
    assert.strictEqual(ends, 2);
    task.close();
});

test('T-gap11', '异步任务未 settle：周期到期关窗，end 延后到 settle', async () => {
    const task = new Mcall({ gap: 60 });
    let settled = false;
    let ends = 0;
    task.on('end', () => { ends += 1; });
    task(() => new Promise<void>((r) => setTimeout(() => { settled = true; r(); }, 120)));
    await sleep(80); // 周期 60 已到期，fn 未 settle
    assert.strictEqual(settled, false);
    assert.strictEqual(ends, 0);
    await sleep(100); // t≈180：settle 后 end
    assert.strictEqual(settled, true);
    assert.strictEqual(ends, 1);
    task.close();
});

test('T-gap12', 'paused 下入队不开窗：pending > 0 而 windowOpen 为 false', () => {
    const task = new Mcall({ gap: 100 });
    task.pause();
    task(() => {});
    const s = task.stats();
    assert.strictEqual(s.pending, 1);
    assert.strictEqual(s.windowOpen, false);
    task.close();
});

test('T-gap13', 'save 下 run 追加不替换：周期末结算只执行末条，其余 drop(replaced-run)', async () => {
    const task = new Mcall({ gap: 80, leading: false, opt: { pending: 'save' } });
    const out: Out = [];
    const drops: string[] = [];
    let ends = 0;
    task.on('drop', (e: any) => drops.push(e.result));
    task.on('end', () => { ends += 1; });
    task(mk(out, 1));
    task(mk(out, 2));
    assert.strictEqual(task.size(), 2);
    await sleep(130); // 周期 80 到期：无 exec 监听 → 默认执行末条
    assert.deepStrictEqual(out, [2]);
    assert.deepStrictEqual(drops, ['replaced-run']);
    assert.strictEqual(ends, 1);
    task.close();
});
