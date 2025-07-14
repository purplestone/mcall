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
    type: 'delay' | 'num' | 'gap' | 'wait';
    delay?: number;
    num?: number;
    gap?: number;
    exec?: Function;
} | {
    type: 'delay';
    delay?: never;
    exec?: Function;
} | {
    type?: 'num';
    num: number;
    delay?: number | null;
    exec?: Function;
} | {
    type: 'num';
    num: number;
    delay?: number | null;
    exec?: Function;
} | {
    type: 'gap';
    gap?: number;
    exec?: Function;
} | {
    type: 'wait';
    exec?: Function;
} | {
    type?: 'delay';
    delay: number;
    exec?: Function;
} | {
    type?: 'gap';
    gap: number;
    exec?: Function;
};
