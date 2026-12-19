/**
 * 目标 API 类型定义 —— 与 Readme-zh.md 的 API 说明逐条对应。
 *
 * 这些类型描述的是「新版 mcall(v0.3 目标)」的公开接口,以 Readme-zh.md + docs/ 为唯一契约:
 *   - 事件含 execDone(after && 异步结束);onExecDone 回调;
 *   - onExec / onRun 可 return false 实现拦截/忽略;
 *   - exec(endOpt?:{type:'end'}) 返回 execAfter 事件对象(异步 fn 时 result 为 Promise 本身,同步返回事件对象);
 *   - pause(blockRun?:{type:'block'}) 传参时连入队一起拒收。
 *
 * 被测实现的指向由本文件顶部的 Mcall 导入决定:
 *   默认指向 ../../src/ds4-pro-813;
 *   用 `pnpm test:src <src-file>` 可自动改写该行并跑 test/run.ts(见 test/run-by.ts)。
 * 各 src 实现均以 `export default` 导出,故此处统一按默认导入。
 */
import Mcall from '../../src/glm5.4.js';

export type TaskFn = (arg?: any) => any;

export type DropReason = 'replaced' | 'cleared' | 'cancelled' | 'closed';

export type McallEvent =
    | { type: 'run'; fn: TaskFn; arg?: unknown }
    | { type: 'exec'; fn: TaskFn; arg?: unknown }
    | { type: 'execAfter'; fn: TaskFn; arg?: unknown; result?: unknown }
    | { type: 'execDone'; fn: TaskFn; arg?: unknown; result?: unknown }
    | { type: 'error'; error: unknown; fn?: TaskFn }
    | { type: 'drop'; fn: TaskFn; arg?: unknown; result: DropReason }
    | { type: 'end' }
    | { type: 'close' };

export type EvtName = 'run' | 'exec' | 'execAfter' | 'execDone' | 'end' | 'error' | 'drop' | 'close';

export type McallOpt = {
    type?: 'delay' | 'num' | 'gap' | 'wait' | 'batch';
    /** 延迟时间(毫秒), > 0 */
    delay?: number;
    /** 并行数, > 0 */
    batch?: number;
    /** 计数,达到进行触发, > 0 */
    num?: number;
    /** 节流间隔(毫秒), > 0 */
    gap?: number;
    /** 前沿触发是否触发(只有 gap 模式默认为 true) */
    leading?: boolean;
    /** 兜底间隔(毫秒);各模式默认值:delay-2000, num-2000, wait-0, batch-0(单任务超时) */
    maxWait?: number;
    /** 执行函数前事件回调;可 return false 实现拦截(空执行) */
    onExec?: (evt: McallEvent) => boolean | void;
    /** 执行函数后事件回调(不等异步) */
    onExecAfter?: (evt: McallEvent) => void;
    /** 执行函数后事件回调(after && 异步结束) */
    onExecDone?: (evt: McallEvent) => void;
    /** 添加队列事件回调;可 return false 实现忽略 */
    onRun?: (evt: McallEvent) => boolean | void;
    /** 执行任务被丢弃事件回调(慎用,开销大) */
    onDrop?: (evt: McallEvent) => void;
    /** 并行队列完成事件回调 */
    onEnd?: (evt: McallEvent) => void;
    /** 执行任务时 catch 住 Error 的回调 */
    onError?: (evt: McallEvent) => void;
    /** 销毁任务实例事件回调 */
    onClose?: (evt: McallEvent) => void;
};

/** set() 允许动态更新的参数(不能改 type;不会隐式推断 maxWait) */
export type McallSetOpt = {
    delay?: number;
    batch?: number;
    num?: number;
    gap?: number;
    leading?: boolean;
    maxWait?: number;
};

export interface McallTask {
    /** 添加执行函数(同 task.run());arg 既是执行函数入参,也会在事件对象中被引用;fn this -> undefined */
    (fn: TaskFn, arg?: unknown): void;
    /** 添加执行函数 */
    run(fn: TaskFn, arg?: unknown): void;
    /**
     * 手动触发执行,返回 execAfter 事件对象;
     * 异步 fn 时该事件的 result 为 Promise 本身(execAfter 不等异步),exec() 仍同步返回事件对象;
     * 无可执行函数时返回 undefined;batch 模式调用抛错;
     * endOpt:{type:'end'} 时强制执行并进入 end 阶段。
     */
    exec(endOpt?: { type: 'end' }): McallEvent | undefined;
    /** 返回一个 Promise,onEnd 事件时触发结束(空闲态 size()==0 直接 resolve;close 强制 resolve) */
    done(): Promise<void>;
    /** 暂停任务触发,保留最后一次(exec阶段)该执行的函数;传 {type:'block'} 时连入队一起拒收 */
    pause(blockRun?: { type: 'block' }): void;
    /** 任务是否暂停触发 */
    isPaused(): boolean;
    /** 执行保留的最后一次执行函数,并恢复任务触发 */
    resume(): void;
    /** 事件触发后执行 fn(arg),用于安全重入(本次事件派发结束后再入队) */
    next(fn: TaskFn, arg?: unknown): void;
    /** 取消某条执行函数(按 fn(+arg) 引用匹配,命中返回 true、未命中 false) */
    cancel(fn: TaskFn, arg?: unknown): boolean;
    /** 清除所有添加的待执行函数,重置计时计数 */
    clear(): void;
    /** 销毁实例;销毁后所有方法(除 isClosed、close)会报错;close 幂等 */
    close(): void;
    /** 动态更新模式下的参数,不能改 type;会立即结算当前任务,参数下一周期生效 */
    set(opt: McallSetOpt): void;
    /** 实例是否已经销毁 */
    isClosed(): boolean;
    /** 还未调用的执行函数数量(batch 模式为剩余未执行数量,其余模式返回 0 | 1) */
    size(): number;
    /** 事件监听 */
    on(evtName: EvtName, callback: (evt: McallEvent) => void): void;
    /** 移除事件监听 */
    off(evtName: EvtName, callback: (evt: McallEvent) => void): void;
}

/** 工厂式实例:Mcall(opt) */
export function mcall(opt?: McallOpt): McallTask {
    return (Mcall as any)(opt) as McallTask;
}

/** 构造式实例:new Mcall(opt) */
export function newMcall(opt?: McallOpt): McallTask {
    return new (Mcall as any)(opt) as McallTask;
}
