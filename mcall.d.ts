/**
 * mcall · 轻量级函数调用管理工具
 *
 * 五种调度模式：delay（时间防抖）、num（计数防抖）、gap（节流）、batch（并发限流）、wait（手动触发）。
 * 契约来源：readme-zh.md / spec.md / docs/usage-*.md / prd.md / docs/flow-*.md / test/**
 */
type McallMode = 'delay' | 'num' | 'gap' | 'batch' | 'wait';
type TaskFn = (arg?: unknown) => unknown;
type DropReason = 'replaced-run' | 'replaced-exec' | 'cleared' | 'cancelled' | 'closed' | 'false-exec' | 'false-run';
type EventName = 'run' | 'exec' | 'execAfter' | 'execDone' | 'drop' | 'end' | 'error' | 'close';
type McallEvent = {
    type: EventName;
    fn?: TaskFn;
    arg?: unknown;
    result?: unknown;
    error?: unknown;
    errors?: unknown[];
    pending?: ReadonlyArray<{
        fn: TaskFn;
        arg?: unknown;
    }>;
    [key: string]: unknown;
};
type ExecReturn = false | number | [TaskFn | null | undefined, unknown?] | undefined | void;
type McallOptions = {
    type?: McallMode;
    delay?: number;
    num?: number;
    gap?: number;
    batch?: number;
    wait?: number;
    maxWait?: number;
    leading?: boolean;
    opt?: {
        pending?: 'replace' | 'save';
        cycle?: 'run' | 'open';
    };
    onRun?: (evt: McallEvent) => unknown;
    onExec?: (evt: McallEvent) => ExecReturn;
    onExecAfter?: (evt: McallEvent) => void;
    onExecDone?: (evt: McallEvent) => void;
    onDrop?: (evt: McallEvent) => void;
    onEnd?: (evt: McallEvent) => void;
    onError?: (evt: McallEvent) => void;
    onClose?: (evt: McallEvent) => void;
};
type McallStats = {
    mode: McallMode;
    paused: boolean;
    closed: boolean;
    windowOpen: boolean;
    pending: number;
    active: number;
};
type McallListener = (evt: McallEvent) => unknown;
type McallEventMap = {
    [K in EventName]: McallEvent & {
        type: K;
    };
};
/** set() 可动态更新的参数（不能改 type；不会隐式推断 maxWait）。 */
type McallSetOptions = {
    delay?: number;
    num?: number;
    gap?: number;
    batch?: number;
    maxWait?: number;
    leading?: boolean;
    opt?: {
        pending?: 'replace' | 'save';
        cycle?: 'run' | 'open';
    };
};
/** 实例形态：本身是函数（调用等价 run），同时带全部实例方法。 */
interface McallTask {
    (fn: TaskFn, arg?: unknown): boolean;
    run(fn: TaskFn, arg?: unknown): boolean;
    exec(endOpt?: 'end' | {
        type: 'end';
    }): McallEvent | false | 'paused' | undefined;
    done(): Promise<McallTask>;
    pause(mode?: 'block' | {
        type: 'block';
    }): McallTask;
    resume(): McallTask;
    isPaused(): boolean;
    next(fn: TaskFn, arg?: unknown): McallTask;
    cancel(fn: TaskFn, arg?: unknown): boolean;
    clear(): McallTask;
    set(opt: McallSetOptions): McallTask;
    close(): McallTask;
    isClosed(): boolean;
    size(): number;
    stats(): McallStats;
    on(name: EventName, cb: McallListener): McallTask;
    off(name: EventName, cb: McallListener): McallTask;
}
interface McallConstructor {
    (input?: McallOptions): McallTask;
    new (input?: McallOptions): McallTask;
    prototype: McallTask;
}
/** 公开错误类：mcall 自身产生的错误均为 McallError，执行函数抛出的错误原样透传。 */
declare class McallError extends Error {
    /** MCALL_INVALID_OPTION / MCALL_TIMEOUT / MCALL_BATCH_EXEC_UNSUPPORTED / MCALL_REENTRANT */
    code: string;
    constructor(message: string, code?: string);
}
declare const _default: McallConstructor;

export { McallError, _default as default };
export type { DropReason, EventName, ExecReturn, McallConstructor, McallEvent, McallEventMap, McallListener, McallMode, McallOptions, McallSetOptions, McallStats, McallTask, TaskFn };
