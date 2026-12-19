/**
 * 轻量测试运行器(无第三方依赖,与现有 `ts-node ./test/index.test.ts` 风格一致)
 *
 * 用法:
 *   import * as runner from './support/runner';
 *   const { file, test, sleep } = runner;
 *   const assert: typeof runner.assert = runner.assert;   // 显式标注，assertion 签名才生效
 *   const { Mcall } = runner.exports();   // 被测实现的唯一入口
 *   file('delay');
 *   test('T-a1b2c3', 'case title', async () => { ... });
 *
 * 用例编号:
 *   - `T-<语义 slug>`：字母数字，段间用 `-`（如 `T-evt-order`、`T-a1b2c3`）；
 *     随机号仍可用 `node scripts/reqflow.mjs gen-test-id` 生成；
 *   - 编号在注册时校验：格式非法或重复直接抛错；
 *   - `getTestIds()` 返回已注册的全部编号，`getTestCases()` 返回 `{ id, title, label, fn }`。
 *
 * 时间类断言策略:
 *   - 定时器只会「晚点」触发,不会提前,因此
 *     断言「尚未执行」放在最早触发点之前(留 ≥50ms 余量);
 *     断言「已执行」放在最晚可能触发点之后(留 ≥50ms 余量)。
 *
 * 异步错误路径:
 *   - Readme「不监听 error 事件,执行函数运行会直接抛错」在定时器/泵路径上表现为
 *     uncaughtException / unhandledRejection。installAsyncErrorHandlers() 统一接管:
 *       · 若某用例正通过 captureNextAsyncError() 等待该错误 → 交给该用例断言;
 *       · 否则记为「意外异步错误」,runAll 结束时计入失败,避免缺陷被静默吞掉。
 */
import assert from 'assert';
import McallDefault, { McallError } from '../../src/mcall.js';

/**
 * 被测实现的唯一入口：测试文件不直接 import 'mcall'，
 * 统一 `const { Mcall } = runner.exports();`（换实现只改本文件顶部 import）。
 */
function implExports() {
    return { Mcall: McallDefault as any, McallError: McallError as any };
}
export { implExports as exports, implExports as getExports };

export type TestCase = { id: string; title: string; label: string; fn: () => void | Promise<void> };

const cases: TestCase[] = [];
let prefix = '';

/** 测试用例编号格式：T- 前缀 + 语义 slug（字母数字，段间用 `-`，如 T-evt-order / T-a1b2c3） */
const TEST_ID_RE = /^T-[0-9A-Za-z]+(?:-[0-9A-Za-z]+)*$/;

/** 声明当前测试文件所属分组(展示用) */
export function file(name: string): void {
    prefix = name;
}

/** 注册一个测试用例：test(id, title, call) */
export function test(id: string, title: string, fn: () => void | Promise<void>): void {
    if (!TEST_ID_RE.test(id)) {
        throw new Error(`非法测试用例编号: ${id}（应形如 T-evt-order：T- + 字母数字，段间用 -）`);
    }
    if (cases.some((c) => c.id === id)) {
        throw new Error(`测试用例编号重复: ${id}`);
    }
    cases.push({ id, title, label: `${prefix} > ${id} ${title}`, fn });
}

/** 已注册的全部用例编号（按注册顺序） */
export function getTestIds(): string[] {
    return cases.map((c) => c.id);
}

/** 已注册的全部用例 */
export function getTestCases(): TestCase[] {
    return cases.slice();
}

/** 等待指定毫秒 */
export function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------- 异步错误捕获

const unexpectedAsyncErrors: { kind: string; err: any }[] = [];
let pendingCapture: ((err: any) => void) | null = null;

/**
 * 等待下一个 uncaughtException / unhandledRejection(用于「无 error 监听 → 直接抛错」的异步路径)。
 * 必须在触发错误之前调用;超时未捕获则 reject。
 */
export function captureNextAsyncError(timeoutMs = 2000): Promise<any> {
    return new Promise((resolve, reject) => {
        let settled = false;
        let timer: ReturnType<typeof setTimeout>;
        const handler = (err: any) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            pendingCapture = null;
            resolve(err);
        };
        timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            if (pendingCapture === handler) pendingCapture = null;
            reject(new Error(`no async error captured within ${timeoutMs}ms`));
        }, timeoutMs);
        pendingCapture = handler;
    });
}

function routeAsyncError(kind: string, err: any): void {
    if (pendingCapture) {
        const h = pendingCapture;
        pendingCapture = null;
        h(err);
        return;
    }
    unexpectedAsyncErrors.push({ kind, err });
    console.log(`  [${kind}]`, err && err.message ? err.message : err);
}

/** 安装进程级异步错误兜底(由 run.ts 调用一次) */
export function installAsyncErrorHandlers(): void {
    process.on('uncaughtException', (err) => routeAsyncError('uncaughtException', err));
    process.on('unhandledRejection', (err) => routeAsyncError('unhandledRejection', err));
}

/** 未被任何用例认领的异步错误(计入失败) */
export function getUnexpectedAsyncErrors(): { kind: string; err: any }[] {
    return unexpectedAsyncErrors;
}

// ---------------------------------------------------------------- 报错定位

/** 把绝对路径转为相对工作区的可读路径 */
function toRelative(file: string): string {
    const root = process.cwd().replace(/\\/g, '/').replace(/\/+$/, '') + '/';
    return file.startsWith(root) ? file.slice(root.length) : file;
}

/**
 * 从错误堆栈中定位报错源码位置(文件:行:列)。
 * 规则:取最深的、位于项目内(test/ 或 src/)且非 runner 自身、非 node_modules 的 .ts 帧;
 * assert 内部帧(node:internal/...)与 Promise/定时器包装帧因不含 .ts 会被自然跳过。
 * 找不到(如抛出的是无堆栈的字符串)时返回空串。
 */
function locateError(e: any): string {
    const stack: string = e && e.stack ? String(e.stack) : '';
    const frames = stack.split('\n').slice(1); // 跳过首行错误消息
    const re = /([^\s()]+\.ts):(\d+):(\d+)/;
    let fallback = '';
    for (const line of frames) {
        const m = re.exec(line);
        if (!m) continue;
        const file = m[1].replace(/\\/g, '/');
        if (file.includes('node_modules')) continue;
        if (/\/test\/support\/runner\.ts$/.test(file)) continue; // runAll 的 await 帧
        const at = `${toRelative(file)}:${m[2]}:${m[3]}`;
        if (/\/(test|src)\//.test(file)) return at;
        if (!fallback) fallback = at; // 项目外但非 node_modules 的兜底
    }
    return fallback;
}

/** 顺序执行全部用例,返回通过/失败数量(含意外异步错误) */
export async function runAll(): Promise<{ pass: number; fail: number; total: number; unexpected: number }> {
    let pass = 0;
    let fail = 0;
    for (const c of cases) {
        const started = Date.now();
        try {
            await c.fn();
            pass++;
            console.log(`  PASS  ${c.label} (${Date.now() - started}ms)`);
        } catch (e: any) {
            fail++;
            console.log(`  FAIL  ${c.label}`);
            const at = locateError(e);
            if (at) {
                console.log(`        at ${at}`);
            }
            const msg = e && e.message ? String(e.message) : String(e);
            console.log('        ' + msg.split('\n').join('\n        '));
        }
    }
    const unexpected = unexpectedAsyncErrors.length;
    if (unexpected > 0) {
        console.log(`\n  ${unexpected} unexpected async error(s) (no error listener / uncaught):`);
        for (const u of unexpectedAsyncErrors) {
            console.log(`        [${u.kind}] ${u.err && u.err.message ? u.err.message : String(u.err)}`);
        }
    }
    console.log(`\nresult: ${pass} passed, ${fail} failed, ${cases.length} total, ${unexpected} unexpected async error(s)`);
    return { pass, fail, total: cases.length, unexpected };
}

export { assert };
