/**
 * 用指定 src 实现跑 mcall 规格套件
 *
 * 用法:
 *   tsx test/run-by.ts src/qw3.8.js
 *   tsx test/run-by.ts qw3.8              # 省略 src/ 与扩展名亦可自动解析
 *   tsx test/run-by.ts dist/min/qw3.8.min.js   # 压缩产物同样可测
 *   tsx test/run-by.ts src/mcall.ts
 *
 * 实现文件只需是 ESM 模块(export default Mcall + 可选 McallError);
 * 改写按「导入绑定名」匹配,所以当前指向 src/ 还是 dist/min/ 都不影响再次切换。
 *
 * 流程:
 *   1. 改写 test/support/runner.ts 顶部
 *      `import McallDefault, { McallError } from '...'` 的指向为给定 src;
 *      (test/support/types.ts 里同类的 `import Mcall from '...'` 一并同步,纯类型文件,不影响运行)
 *   2. 动态 import test/run.ts(与 `pnpm test` 同一个规格套件);
 *   3. 把完整输出(含每条失败的行号)写入 test/logs/<src名>.test.log,同时回显终端。
 *
 * 说明:
 *   - 本仓库 package.json 为 "type": "module",tsx 按 ESM 加载本文件:
 *     路径一律基于 import.meta.url(没有 __dirname),入口用动态 import(没有 require);
 *   - .ts/.tsx/.mts/.cts 生成不带扩展名的说明符(tsx 可解析);
 *     .js/.mjs/.cjs 保留扩展名(Node ESM 要求显式后缀);
 *   - 日志文件名取自 src 的基名,重复运行同一 src 会覆盖旧日志;
 *   - 退出码沿用 test/run.ts 的结果(有失败用例则为 1),便于 CI 判定。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const LOGS_DIR = path.join(HERE, 'logs');

/** 被测实现的导入点:runner.ts 是运行时唯一入口(必须改);types.ts 只承载类型(能改则同步) */
/**
 * 按导入绑定名匹配,而不是按说明符是否含 /src/:
 * runner.ts 的导入可能已被改到 ../../dist/min/xxx.min.js 之类的仓库外/非 src 位置,
 * 用绑定名(McallDefault / Mcall)才能保证反复切换实现时仍能改写。
 * 注意 `Mcall\b` 不会命中 `McallDefault`(两者之间无单词边界)。
 */
const IMPL_FILES = [
    {
        file: path.join(HERE, 'support', 'runner.ts'),
        required: true,
        re: /^(import\s+McallDefault\b[^'"]*?\s+from\s+)(['"])([^'"]+)\2(\s*;?)$/m,
    },
    {
        file: path.join(HERE, 'support', 'types.ts'),
        required: false,
        re: /^(import\s+Mcall\b[^'"]*?\s+from\s+)(['"])([^'"]+)\2(\s*;?)$/m,
    },
];

/** 源文件可接受的扩展名 */
const SRC_EXT_RE = /\.(mts|cts|tsx|ts|mjs|cjs|js)$/i;
/** TS 家族的说明符剥掉扩展名(tsx/ts-node 可解析) */
const TS_EXT_RE = /\.(mts|cts|tsx|ts)$/i;
/** 省略扩展名时依次尝试的后缀 */
const EXT_CANDIDATES = ['', '.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs'];

function die(msg: string, code = 2): never {
    console.error(`[test:src] ${msg}`);
    (process as any).exit(code);
    throw new Error(msg); // 保证 TS 的控制流收窄
}

function usage(): void {
    console.log([
        '用法: tsx test/run-by.ts <src-file>',
        '',
        '  1) 改写 test/support/runner.ts 的 McallDefault 指向 <src-file>',
        '  2) 运行 test/run.ts',
        '  3) 输出写入 test/logs/<src名>.test.log',
        '',
        '示例:',
        '  tsx test/run-by.ts src/qw3.8.js',
        '  tsx test/run-by.ts qw3.8',
        '  tsx test/run-by.ts dist/min/qw3.8.min.js',
        '  tsx test/run-by.ts src/mcall.ts',
    ].join('\n'));
}

function isFile(p: string): boolean {
    try {
        return fs.statSync(p).isFile();
    } catch {
        return false;
    }
}

/** 解析用户传入的 src 路径:支持绝对路径、相对仓库根、省略 src/ 前缀、省略扩展名 */
function resolveSrc(arg: string): string | null {
    const names = SRC_EXT_RE.test(arg) ? [arg] : EXT_CANDIDATES.map((e) => arg + e);
    const list: string[] = [];
    const push = (p: string) => {
        const abs = path.resolve(p);
        if (!list.includes(abs)) list.push(abs);
    };

    for (const n of names) {
        if (path.isAbsolute(n)) {
            push(n);
            continue;
        }
        push(path.resolve(process.cwd(), n));
        push(path.resolve(ROOT, n));
        push(path.join(ROOT, 'src', n));
        push(path.join(ROOT, 'src', path.basename(n)));
    }

    return list.find(isFile) || null;
}

/** 由 src 绝对路径算出导入说明符(相对 runner.ts 所在目录) */
function specFor(srcAbs: string): string {
    const rel = path.relative(path.dirname(IMPL_FILES[0].file), srcAbs).split(path.sep).join('/');
    const spec = rel.startsWith('.') ? rel : './' + rel;
    return spec.replace(TS_EXT_RE, '');
}

/** 仓库自带实现的说明符(用完后提示如何切回) */
const DEFAULT_SPEC = specFor(path.join(ROOT, 'src', 'mcall.ts'));

type ImplRewrite = { rel: string; prev: string; spec: string; changed: boolean };

/** 把各导入点的 Mcall 指到目标 src,返回改写结果 */
function rewriteImpl(srcAbs: string, spec: string): ImplRewrite[] {
    const out: ImplRewrite[] = [];

    for (const item of IMPL_FILES) {
        const rel = path.relative(ROOT, item.file).split(path.sep).join('/');
        if (!isFile(item.file)) {
            if (item.required) die(`找不到 ${rel}`);
            continue;
        }

        const text = fs.readFileSync(item.file, 'utf8');
        const m = item.re.exec(text);
        if (!m) {
            if (item.required) die(`未在 ${rel} 中找到 "import McallDefault, { McallError } from '...'" 行`);
            continue;
        }

        const prev = m[3];
        const next = text.replace(
            item.re,
            (_m: string, head: string, q: string, _spec: string, tail: string) => `${head}${q}${spec}${q}${tail}`,
        );
        const changed = next !== text;
        if (changed) fs.writeFileSync(item.file, next);
        out.push({ rel, prev, spec, changed });
    }

    return out;
}

/** 打开日志文件并返回句柄 */
function openLog(base: string): { fd: number; logPath: string } {
    fs.mkdirSync(LOGS_DIR, { recursive: true });
    const logPath = path.join(LOGS_DIR, `${base}.test.log`);
    return { fd: fs.openSync(logPath, 'w'), logPath };
}

function writeFd(fd: number, chunk: string | Buffer): void {
    try {
        (fs.writeSync as any)(fd, chunk);
    } catch {
        /* 日志写失败不影响测试本身 */
    }
}

/** 把 stdout/stderr 同时写入日志文件(tee) */
function teeStream(fd: number, stream: NodeJS.WriteStream): void {
    const orig = stream.write.bind(stream);
    (stream as any).write = (chunk: any, encoding?: any, cb?: any): boolean => {
        writeFd(fd, typeof chunk === 'string' ? chunk : Buffer.from(chunk));
        return orig(chunk, encoding, cb);
    };
}

// ---------------------------------------------------------------- main

const arg = process.argv[2];
if (!arg || arg === '-h' || arg === '--help') {
    usage();
    (process as any).exit(arg ? 0 : 2);
}

const srcAbs = resolveSrc(arg) || die(`找不到源文件: ${arg}`);
const spec = specFor(srcAbs);
const rewrites = rewriteImpl(srcAbs, spec);
const base = path.basename(srcAbs).replace(SRC_EXT_RE, '');
const { fd, logPath } = openLog(base);

const relSrc = path.relative(ROOT, srcAbs).split(path.sep).join('/');
const relLog = path.relative(ROOT, logPath).split(path.sep).join('/');

writeFd(fd, [
    '# mcall 规格套件运行',
    `# src      : ${relSrc}`,
    ...rewrites.map((r) => `# ${r.rel.padEnd(9)}: Mcall -> '${r.spec}'${r.changed ? '' : '  (已是该指向)'}`),
    `# time     : ${new Date().toLocaleString('zh-CN', { hour12: false })}`,
    `# cmd      : ${process.execPath} ${process.argv.slice(1).join(' ')}`,
    '# ' + '-'.repeat(72),
    '',
].join('\n'));

teeStream(fd, process.stdout);
teeStream(fd, process.stderr);

console.log(`[test:src] src      : ${relSrc}`);
for (const r of rewrites) {
    console.log(`[test:src] ${r.rel} : Mcall -> '${r.spec}'${r.changed ? '' : '  (已是该指向)'}`);
}
console.log(`[test:src] log      : ${relLog}`);
console.log('');

const realExit = process.exit.bind(process);
(process as any).exit = (code?: number) => {
    // runner.ts 会被改成指向本次 src,提示如何切回仓库自带实现
    if (spec !== DEFAULT_SPEC) {
        console.log(`[test:src] runner.ts 现指向 '${spec}';切回默认: tsx test/run-by.ts src/mcall.ts`);
    }
    writeFd(fd, [`# ${'-'.repeat(72)}`, `# log  : ${relLog}`, `# exit : ${code ?? 0}`, ''].join('\n'));
    try {
        fs.closeSync(fd);
    } catch {
        /* ignore */
    }
    realExit(code as any);
};

// test/run.ts 自带入口:跑完会调用 process.exit(有失败则退出码 1),
// 上面的 process.exit 劫持负责收尾(写 footer、关闭日志句柄)。
// ESM 下没有 require,用动态 import + file URL 启动入口(tsx 会按扩展名加载 .ts)。
const RUN_TS = path.join(HERE, 'run.ts');
try {
    await import(pathToFileURL(RUN_TS).href);
} catch (err: any) {
    console.error('[test:src] 运行 test/run.ts 失败:', err && err.stack ? err.stack : err);
    (process as any).exit(1);
}
