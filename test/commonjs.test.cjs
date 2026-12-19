/**
 * CommonJS 互操作测试 —— 验证 require() 能否正常引用 mcall 的各种形态
 *
 * 运行:
 *   node test/commonjs.test.cjs      # 纯 Node(推荐的消费者视角)
 *   tsx  test/commonjs.test.cjs      # 与仓库工具链一致(源码 .ts 依赖 tsx 的 require 钩子)
 *
 * 覆盖:
 *   1. require(dist/mcall.cjs)  —— package.json "main"/exports.require 指向的 CJS 产物
 *   2. require('mcall')         —— 包自引用,应与 dist/mcall.cjs 是同一模块实例
 *   3. require('..')            —— 目录引用走 package.json main
 *   4. require(src/qw3.8.js)    —— ESM 源码经 require() 加载(Node >= 22.12 的 require(esm))
 *   5. require(src/glm5.4.js)   —— 同上,换一个实现
 *   6. require(src/mcall.ts)    —— TS 源码经 Node 类型擦除(>= 22.18) 或 tsx 钩子加载
 *   7. require(dist/min/*.min.js) —— minify 产物同样可被 require
 *   8. 异步调度 —— require 拿到的构造函数能正常跑定时任务
 *
 * 约定: 每个失败打印断言信息;有失败退出码 1,否则 0;环境不支持时打印 SKIP 而非失败。
 */
'use strict';

const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DIST_CJS = path.join(ROOT, 'dist', 'mcall.cjs');

const SKIP = Symbol('skip');

/** 通用契约：工厂 / new / 同步 exec(end) / 错误码 / MCallError 身份 */
function exercise(Mcall, McallError) {
    const out = [];
    const task = Mcall({ delay: 20 });
    assert.strictEqual(task.stats().mode, 'delay');
    task(() => out.push(1));
    const evt = task.exec({ type: 'end' });
    assert.strictEqual(evt && evt.type, 'execAfter');
    assert.deepStrictEqual(out, [1]);
    assert.strictEqual(task.size(), 0);
    task.close();

    const num = new Mcall({ num: 2 });
    assert.strictEqual(num.stats().mode, 'num');
    assert.strictEqual(num(() => {}), true);
    num.close();

    let thrown = null;
    try {
        new Mcall({ delay: 0 });
    } catch (e) {
        thrown = e;
    }
    assert.ok(thrown, 'delay: 0 应抛错');
    assert.strictEqual(thrown.code, 'MCALL_INVALID_OPTION');
    assert.ok(thrown instanceof McallError, '抛出的错误应为导出的 McallError 实例');
}

/** 把 require 加载 ESM 的兼容性错误转成 SKIP（老 Node 不支持 require(esm)） */
function requireEsm(spec, label) {
    try {
        return require(spec);
    } catch (e) {
        if (e && e.code === 'ERR_REQUIRE_ESM') {
            throw Object.assign(new Error(`Node ${process.versions.node} 不支持 require(ESM)，跳过 ${label}`), { [SKIP]: true });
        }
        throw e;
    }
}

const cases = [];
function test(id, title, fn) {
    cases.push({ id, title, fn });
}

// ---------------------------------------------------------------- 用例

test('T-cjs-dist', 'require(dist/mcall.cjs)：可调用函数 + default 自指 + McallError', () => {
    if (!fs.existsSync(DIST_CJS)) throw Object.assign(new Error('dist/mcall.cjs 不存在，先 pnpm build'), { [SKIP]: true });
    const mod = require(DIST_CJS);
    assert.strictEqual(typeof mod, 'function');
    assert.strictEqual(mod.default, mod, 'module.exports.default 应回指自身（ESM 互操作）');
    assert.strictEqual(typeof mod.McallError, 'function');
    assert.strictEqual(require(DIST_CJS), mod, 'require 缓存应返回同一实例');
    exercise(mod, mod.McallError);
});

test('T-cjs-selfref', "require('mcall')：包自引用命中 exports.require", () => {
    if (!fs.existsSync(DIST_CJS)) throw Object.assign(new Error('dist/mcall.cjs 不存在，先 pnpm build'), { [SKIP]: true });
    const byName = require('mcall');
    const direct = require(DIST_CJS);
    assert.strictEqual(byName, direct, "require('mcall') 应与 require(dist/mcall.cjs) 是同一模块实例");
    exercise(byName, byName.McallError);
});

test('T-cjs-main', "require('..')：目录引用走 package.json main", () => {
    if (!fs.existsSync(DIST_CJS)) throw Object.assign(new Error('dist/mcall.cjs 不存在，先 pnpm build'), { [SKIP]: true });
    const byDir = require('..');
    assert.strictEqual(byDir, require(DIST_CJS), "require('..') 应命中 package.json main（dist/mcall.cjs）");
    exercise(byDir, byDir.McallError);
});

test('T-cjs-src-qw', 'require(src/qw3.8.js)：ESM 源码经 require() 返回命名空间', () => {
    const mod = requireEsm('../src/qw3.8.js', 'src/qw3.8.js');
    assert.strictEqual(typeof mod.default, 'function');
    assert.strictEqual(typeof mod.McallError, 'function');
    assert.strictEqual(require('../src/qw3.8.js'), mod, 'require 缓存应返回同一命名空间');
    exercise(mod.default, mod.McallError);
});

test('T-cjs-src-glm', 'require(src/glm5.4.js)：ESM 源码经 require() 返回命名空间', () => {
    const mod = requireEsm('../src/glm5.4.js', 'src/glm5.4.js');
    assert.strictEqual(typeof mod.default, 'function');
    assert.strictEqual(typeof mod.McallError, 'function');
    exercise(mod.default, mod.McallError);
});

test('T-cjs-src-ts', 'require(src/mcall.ts)：TS 源码经类型擦除 / tsx 钩子加载', () => {
    let mod;
    try {
        mod = require('../src/mcall.ts');
    } catch (e) {
        if (e && (e.code === 'ERR_UNKNOWN_FILE_EXTENSION' || e.code === 'ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING')) {
            throw Object.assign(new Error(`Node ${process.versions.node} 不支持直接 require(.ts)：${e.code}`), { [SKIP]: true });
        }
        throw e;
    }
    assert.strictEqual(typeof mod.default, 'function');
    assert.strictEqual(typeof mod.McallError, 'function');
    exercise(mod.default, mod.McallError);
});

test('T-cjs-min', 'require(dist/min/*.min.js)：minify 产物同样可被 require', () => {
    const files = ['qw3.8.min.js', 'glm5.4.min.js'].map((n) => path.join(ROOT, 'dist', 'min', n));
    const existing = files.filter((f) => fs.existsSync(f));
    if (!existing.length) throw Object.assign(new Error('dist/min 下没有压缩产物，先 node dist/min/report.mjs'), { [SKIP]: true });
    for (const f of existing) {
        const mod = requireEsm(f, path.basename(f));
        assert.strictEqual(typeof mod.default, 'function', `${path.basename(f)} 的 default 应为函数`);
        exercise(mod.default, mod.McallError);
    }
});

test('T-cjs-async', 'require 得到的构造函数可正常调度异步任务', async () => {
    const mod = fs.existsSync(DIST_CJS) ? require(DIST_CJS) : requireEsm('../src/qw3.8.js', 'src/qw3.8.js');
    const Mcall = typeof mod === 'function' ? mod : mod.default;
    const task = Mcall({ delay: 25 });
    const out = [];
    task(() => out.push(1));
    assert.deepStrictEqual(out, [], '未到延迟不应执行');
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.deepStrictEqual(out, [1]);
    assert.strictEqual(task.size(), 0);
    task.close();
});

// ---------------------------------------------------------------- 运行器

async function runAll() {
    console.log('CommonJS require 互操作测试');
    console.log('-'.repeat(64));
    let pass = 0;
    let fail = 0;
    let skipped = 0;
    for (const c of cases) {
        const started = Date.now();
        try {
            await c.fn();
            pass++;
            console.log(`  PASS  ${c.id} ${c.title} (${Date.now() - started}ms)`);
        } catch (e) {
            if (e && e[SKIP]) {
                skipped++;
                console.log(`  SKIP  ${c.id} ${c.title} —— ${e.message}`);
                continue;
            }
            fail++;
            console.log(`  FAIL  ${c.id} ${c.title}`);
            const msg = e && e.message ? String(e.message) : String(e);
            console.log('        ' + msg.split('\n').join('\n        '));
        }
    }
    console.log('');
    console.log(`result: ${pass} passed, ${fail} failed, ${skipped} skipped, ${cases.length} total`);
    return { pass, fail, skipped, total: cases.length };
}

if (require.main === module) {
    runAll().then((r) => process.exit(r.fail ? 1 : 0));
}

module.exports = { runAll, cases };
