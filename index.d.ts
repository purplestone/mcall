interface McallClass {
    (opt?: McallOpt): McallFunc;
    new (opt?: McallOpt): McallFunc;
}
declare const Mcall: McallClass;
type EvtName = 'exec' | 'run';
export default Mcall;
interface McallFunc {
    (exec: Function): void;
    exec: Function;
    run: Function;
    clear: Function;
    close: Function;
    on: (evtName: EvtName, cb: Function) => void;
}
type McallOpt = {
    type?: 'delay';
    delay?: never;
    onExec?: Function;
    onRun?: Function;
} | {
    type?: 'num';
    num: number;
    delay?: number | null;
    onExec?: Function;
    onRun?: Function;
} | {
    type?: 'batch';
    batch: number;
    list?: Function[];
    onExec?: Function;
    onRun?: Function;
    onEnd?: Function;
} | {
    type: 'gap';
    gap?: number;
    onExec?: Function;
    onRun?: Function;
} | {
    type: 'wait';
    onExec?: Function;
    onRun?: Function;
} | {
    type?: 'delay';
    delay: number;
    onExec?: Function;
    onRun?: Function;
} | {
    type?: 'gap';
    gap: number;
    onExec?: Function;
    onRun?: Function;
};
