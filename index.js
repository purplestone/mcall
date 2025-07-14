"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const Mcall = function (opt) {
    opt = opt || {};
    if (!opt.type) {
        if (opt.num) {
            opt.type = 'num';
        }
        else if (opt.delay) {
            opt.type = 'delay';
        }
        else if (opt.gap) {
            opt.type = 'gap';
        }
    }
    opt.type = opt.type || 'delay';
    if (opt.type == 'num') {
        if (!opt.num) {
            throw new Error('opt.num not is null!');
        }
    }
    let iTimeout;
    let iInterval;
    let execFun;
    let numCall = 0;
    let execEvtCall = [opt.exec].filter(Boolean);
    let execEvtRun = [];
    const __fun = function (fn) {
        __fun.run(fn);
    };
    __fun.clear = function () {
        execFun = undefined;
    };
    __fun.close = function () {
        __fun.clear();
        execEvtCall = [];
        execEvtRun = [];
        clearTimeout(iTimeout);
        clearInterval(iInterval);
    };
    __fun.exec = function () {
        let oRetrun;
        try {
            if (execFun) {
                oRetrun = execFun();
            }
        }
        catch (error) {
            throw error;
        }
        execFun = undefined;
        execEvtCall.forEach((cb) => {
            cb && cb(oRetrun, numCall);
        });
    };
    __fun.run = function (fn) {
        numCall++;
        if (opt.type == 'delay' || opt.type == 'num') {
            execFun = fn;
            let execDelay = true;
            if (opt.type == 'num') {
                opt.delay = opt.delay || 1000;
                // @ts-ignore
                if (!(numCall % opt.num)) {
                    __fun.exec();
                    execDelay = false;
                }
                if (opt.delay == Infinity || !opt.delay) {
                    execDelay = false;
                }
            }
            else {
                opt.delay = opt.delay || 300;
            }
            if (execDelay) {
                clearTimeout(iTimeout);
                iTimeout = setTimeout(__fun.exec, opt.delay);
            }
        }
        else if (opt.type == 'gap') {
            opt.gap = opt.gap || 200;
            if (!iInterval) {
                iInterval = setInterval(__fun.exec, opt.gap);
            }
            execFun = fn;
        }
        else if (opt.type == 'wait') {
            execFun = fn;
        }
        execEvtRun.forEach(cb => {
            cb(numCall);
        });
        if (opt.type == 'gap' && numCall == 1) {
            __fun.exec();
        }
    };
    __fun.on = function (evtName, cb) {
        if (evtName == 'exec') {
            execEvtCall.push(cb);
        }
        else if (evtName == 'run') {
            execEvtRun.push(cb);
        }
    };
    return __fun;
};
exports.default = Mcall;
