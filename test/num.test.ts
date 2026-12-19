/**
 * `num` 模式测试 · 契约来源 U-37…U-48 / P-05 #26–#30 / S-05–S-07 / S-11 / S-15 / S-18 / S-21
 *
 * 框架：test/support/runner.ts（file / test(id, title, call) / exports() / sleep / assert）
 */
import * as runner from './support/runner';

const { file, test, sleep } = runner;
const assert: typeof runner.assert = runner.assert;
const { Mcall } = runner.exports();

file('num');

type Out = number[];
const mk = (out: Out, v: number) => () => { out.push(v); };

test('T-vpvm4c', '计数达标执行末条并关窗 → end，前序 pending 各 drop(replaced-run)', async () => {
    const task = new Mcall({ num: 3, maxWait: 0 });
    const out: Out = [];
    const drops: string[] = [];
    let ends = 0;
    task.on('drop', (e: any) => drops.push(e.result));
    task.on('end', () => { ends += 1; });
    task(mk(out, 1));
    task(mk(out, 2));
    assert.deepStrictEqual(out, []);
    task(mk(out, 3)); // 第三次达标
    assert.deepStrictEqual(out, [3]);
    assert.deepStrictEqual(drops, ['replaced-run', 'replaced-run']);
    await sleep(10);
    assert.strictEqual(ends, 1);
    assert.strictEqual(task.size(), 0);
});

test('T-zklgks', 'num = 1 每条 run 立即执行并关窗', async () => {
    const task = new Mcall({ num: 1 });
    const out: Out = [];
    let ends = 0;
    task.on('end', () => { ends += 1; });
    task(mk(out, 1));
    await sleep(10);
    task(mk(out, 2));
    await sleep(10);
    assert.deepStrictEqual(out, [1, 2]);
    assert.strictEqual(ends, 2);
});

test('T-qiwpxx', 'maxWait 默认 cycle:run 随每次 run 重置；cycle:open 时自开窗起算不重置', async () => {
    const task = new Mcall({ num: 5, maxWait: 160 });
    const out: Out = [];
    let ends = 0;
    task.on('end', () => { ends += 1; });
    task(mk(out, 1)); // t=0 开窗，兜底 arm@160
    await sleep(100);
    task(mk(out, 2)); // t≈100：默认 run 重置，兜底推到 t≈260
    assert.deepStrictEqual(out, [], '未到兜底不应执行');
    await sleep(100); // t≈200 < 260：重置后仍未到期（余量 ≥50ms）
    assert.deepStrictEqual(out, []);
    await sleep(120); // t≈320 > 260
    assert.deepStrictEqual(out, [2]);
    assert.strictEqual(ends, 1);
    assert.strictEqual(task.size(), 0);

    // cycle:'open'：只在开窗起算，后续 run 不重置
    const once = new Mcall({ num: 5, maxWait: 160, opt: { cycle: 'open' } });
    const out2: Out = [];
    let ends2 = 0;
    once.on('end', () => { ends2 += 1; });
    once(mk(out2, 1)); // t=0 开窗，兜底 arm@160
    await sleep(100);
    once(mk(out2, 2)); // t≈100：不重置，仍在 t≈160 到期
    assert.deepStrictEqual(out2, []);
    await sleep(120); // t≈220 > 160
    assert.deepStrictEqual(out2, [2]);
    assert.strictEqual(ends2, 1);
    assert.strictEqual(once.size(), 0);
});

test('T-uo9toz', 'exec() 清零计数、窗口继续；达标后再关窗', async () => {
    const task = new Mcall({ num: 3, maxWait: 0 });
    const out: Out = [];
    let ends = 0;
    task.on('end', () => { ends += 1; });
    task(mk(out, 1));
    task(mk(out, 2));
    task.exec();
    assert.deepStrictEqual(out, [2]);
    task(mk(out, 3));
    task(mk(out, 4));
    assert.deepStrictEqual(out, [2]);
    task(mk(out, 5)); // 清零后第 3 条
    assert.deepStrictEqual(out, [2, 5]);
    await sleep(10);
    assert.strictEqual(ends, 1);
    assert.strictEqual(task.size(), 0);
});

test('T-3rd155', 'leading 消费计入 num 阈值，达标关窗 → end', async () => {
    const task = new Mcall({ num: 2, leading: true });
    const out: Out = [];
    let ends = 0;
    task.on('end', () => { ends += 1; });
    task(mk(out, 1)); // 首条立即执行，count=1，窗口继续
    assert.deepStrictEqual(out, [1]);
    assert.strictEqual(task.size(), 0);
    task(mk(out, 2)); // 计数达标 → 立即执行并关窗
    assert.deepStrictEqual(out, [1, 2]);
    await sleep(10);
    assert.strictEqual(ends, 1);
    assert.strictEqual(task.size(), 0);
});

test('T-caqq36', 'paused 下入队派发 run、仍计数；达标记 shouldEnd，resume 兑现', async () => {
    const task = new Mcall({ num: 2, maxWait: 0 });
    const out: Out = [];
    const events: string[] = [];
    const drops: string[] = [];
    let ends = 0;
    task.on('run', () => { events.push('run'); });
    task.on('drop', (e: any) => drops.push(e.result));
    task.on('end', () => { ends += 1; });
    task(mk(out, 1));
    task.pause();
    task(mk(out, 2)); // paused 下入队：仍派发 run、count=2 达标 → 只记 shouldEnd
    assert.deepStrictEqual(events, ['run', 'run']);
    assert.deepStrictEqual(drops, ['replaced-run']);
    assert.deepStrictEqual(out, []);
    assert.strictEqual(ends, 0);
    task.resume();
    assert.deepStrictEqual(out, [2]);
    await sleep(10);
    assert.strictEqual(ends, 1);
});

test('T-f44da2', '{num, delay} → num 模式，delay 作为 maxWait 别名并随每次 run 重置', async () => {
    const task = new Mcall({ num: 3, delay: 160 });
    const out: Out = [];
    let ends = 0;
    task.on('end', () => { ends += 1; });
    assert.strictEqual(task.stats().mode, 'num');
    task(mk(out, 1));
    await sleep(100);
    task(mk(out, 2)); // 默认 run 重置，别名兜底推到 t≈260
    await sleep(100); // t≈200 < 260：未到期（余量 ≥50ms）
    assert.deepStrictEqual(out, []);
    await sleep(120); // t≈320 > 260
    assert.deepStrictEqual(out, [2]);
    assert.strictEqual(ends, 1);
    assert.strictEqual(task.size(), 0);
});

test('T-e9oqvs', 'num = 1 与 leading 组合：每次 run 一次 end，频率不变', async () => {
    const task = new Mcall({ num: 1, leading: true, maxWait: 0 });
    const out: Out = [];
    let ends = 0;
    task.on('end', () => { ends += 1; });
    task(mk(out, 1));
    await sleep(10);
    task(mk(out, 2));
    await sleep(10);
    assert.deepStrictEqual(out, [1, 2]);
    assert.strictEqual(ends, 2);
    assert.strictEqual(task.size(), 0);
});

test('T-4wuo9k', '非法 num 与冲突组合抛 MCALL_INVALID_OPTION', () => {
    const isInvalid = (e: any) => e && e.code === 'MCALL_INVALID_OPTION';
    const bad: any[] = [
        { num: 0 },
        { num: -1 },
        { num: 1.5 },
        { num: NaN },
        { num: 2, gap: 100 }, // 两个主参数且非合法组合（S-02）
        { type: 'num' },      // 显式 type 缺主参数（S-03）
    ];
    for (const o of bad) {
        assert.throws(() => new Mcall(o), isInvalid, JSON.stringify(o));
    }
    assert.strictEqual(new Mcall({ num: 2, delay: 0 }).stats().mode, 'num');
});

test('T-34b2pm', 'cancel() 命中：清 pending、count 不清零、不关窗，后续 run 仍能达标', async () => {
    const task = new Mcall({ num: 2, maxWait: 120 });
    const out: Out = [];
    const drops: string[] = [];
    let ends = 0;
    task.on('drop', (e: any) => drops.push(e.result));
    task.on('end', () => { ends += 1; });
    const fn = () => { out.push(99); };
    task(fn, 'arg');
    assert.strictEqual(task.cancel(fn, 'arg'), true);
    assert.deepStrictEqual(drops, ['cancelled']);
    assert.strictEqual(task.size(), 0);
    task(mk(out, 2)); // count 保留为 1 → 本条达标，立即执行
    assert.deepStrictEqual(out, [2]);
    await sleep(10);
    assert.strictEqual(ends, 1);
    assert.strictEqual(task.size(), 0);
});

test('T-5jfnyr', "pause('block') 完全忽略入队：返回 false、无事件、不计数", async () => {
    const task = new Mcall({ num: 2, maxWait: 0 });
    const out: Out = [];
    const events: string[] = [];
    let ends = 0;
    task.on('run', () => { events.push('run'); });
    task.on('drop', () => { events.push('drop'); });
    task.on('end', () => { ends += 1; });
    task.pause('block');
    assert.strictEqual(task.run(mk(out, 1)), false);
    assert.strictEqual(task.size(), 0);
    assert.deepStrictEqual(events, []);
    task.resume();
    task(mk(out, 2)); // 若被忽略的入队曾计数，本条即达标 → 立即执行
    assert.deepStrictEqual(out, []);
    task(mk(out, 3));
    assert.deepStrictEqual(out, [3]);
    await sleep(10);
    assert.strictEqual(ends, 1);
});

test('T-9tmvs7', 'paused 下 maxWait 到期只记 shouldEnd，pending 保留，resume 兑现', async () => {
    const task = new Mcall({ num: 5, maxWait: 80 });
    const out: Out = [];
    let ends = 0;
    task.on('end', () => { ends += 1; });
    task(mk(out, 1)); // 开窗并 arm maxWait@80
    task.pause();
    await sleep(120); // 到期：只记 shouldEnd，不关窗、不消费
    assert.deepStrictEqual(out, []);
    assert.strictEqual(ends, 0);
    assert.strictEqual(task.size(), 1);
    task.resume(); // 已到期 → 执行并关窗
    assert.deepStrictEqual(out, [1]);
    await sleep(10);
    assert.strictEqual(ends, 1);
    assert.strictEqual(task.size(), 0);
});

test('T-3lojcl', 'num 达标但 fn 异步未 settle：end 延后，done() 随 settle resolve', async () => {
    const task = new Mcall({ num: 2, maxWait: 0 });
    const out: Out = [];
    let ends = 0;
    let release: () => void = () => { throw new Error('release 未就绪'); };
    task.on('end', () => { ends += 1; });
    task(mk(out, 1)); // count=1，待替换
    task(() => new Promise<void>((r) => { release = () => { r(); }; })); // count=2 达标，执行本条
    await sleep(10);
    assert.deepStrictEqual(out, []); // 首条被替换，未执行
    assert.strictEqual(ends, 0);     // active 未归零，end 延后
    const p = task.done();
    release();
    await p;
    assert.strictEqual(ends, 1);
});

test('T-z5a4q9', 'save 下 run 追加不丢，num 达标结算只执行末条，其余 drop(replaced-run)', async () => {
    const task = new Mcall({ num: 3, opt: { pending: 'save' }, maxWait: 0 });
    const out: Out = [];
    const drops: string[] = [];
    let ends = 0;
    task.on('drop', (e: any) => drops.push(e.result));
    task.on('end', () => { ends += 1; });
    task(mk(out, 1));
    task(mk(out, 2));
    assert.strictEqual(task.size(), 2);
    assert.deepStrictEqual(out, []);
    task(mk(out, 3)); // 达标：执行末条，其余各 drop(replaced-run)
    assert.deepStrictEqual(out, [3]);
    assert.strictEqual(task.size(), 0);
    assert.deepStrictEqual(drops, ['replaced-run', 'replaced-run']);
    await sleep(10);
    assert.strictEqual(ends, 1);
});

test('T-m45lb4', 'num 达标结算走 exec 返回值：执行指定序号，其余 drop(replaced-exec)', async () => {
    const task = new Mcall({
        num: 3,
        opt: { pending: 'save' },
        maxWait: 0,
        onExec: () => 1,
    });
    const out: string[] = [];
    const drops: string[] = [];
    let ends = 0;
    task.on('drop', (e: any) => drops.push(e.result));
    task.on('end', () => { ends += 1; });
    task(() => { out.push('A'); });
    task(() => { out.push('B'); });
    task(() => { out.push('C'); }); // 达标：onExec 指定索引 1
    assert.deepStrictEqual(out, ['B']);
    assert.deepStrictEqual(drops, ['replaced-exec', 'replaced-exec']);
    assert.strictEqual(task.size(), 0);
    await sleep(10);
    assert.strictEqual(ends, 1);
});

test('T-hajdui', 'num 达标事件顺序：run → run → drop → run → drop → exec → execAfter → execDone → end', async () => {
    const task = new Mcall({ num: 3, maxWait: 0 });
    const seq: string[] = [];
    (['run', 'drop', 'exec', 'execAfter', 'execDone', 'end'] as const).forEach((n) => {
        task.on(n as any, () => { seq.push(n); });
    });
    task(() => {});
    task(() => {});
    task(() => {}); // 第三次达标
    await sleep(20);
    assert.deepStrictEqual(
        seq,
        ['run', 'run', 'drop', 'run', 'drop', 'exec', 'execAfter', 'execDone', 'end'],
    );
});

test('T-xsfrfk', 'set({}) 空闲 num 实例同样派发 end', async () => {
    const task = new Mcall({ num: 3 });
    let ends = 0;
    task.on('end', () => { ends += 1; });
    task.set({});
    await sleep(10);
    assert.strictEqual(ends, 1);
    assert.strictEqual(task.size(), 0);
});

test('T-ljf4pl', 'stats() 快照：达标前后 pending / windowOpen；paused 入队不开窗', () => {
    const task = new Mcall({ num: 3, maxWait: 0 });
    task(() => {});
    assert.strictEqual(task.stats().pending, 1);
    assert.strictEqual(task.stats().windowOpen, true);
    task(() => {});
    assert.strictEqual(task.stats().pending, 1);
    task(() => {}); // 达标关窗
    assert.strictEqual(task.stats().pending, 0);
    assert.strictEqual(task.stats().windowOpen, false);

    const paused = new Mcall({ num: 5, maxWait: 0 });
    paused.pause();
    paused(() => {});
    assert.strictEqual(paused.stats().pending, 1);
    assert.strictEqual(paused.stats().windowOpen, false);
    paused.close();
});
