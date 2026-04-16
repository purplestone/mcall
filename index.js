"use strict";
Object.defineProperty(exports,'__esModule',{value:true});
const Mcall = function (opt) {
    opt = opt || {};
    let numCall = 0;
    if (!opt.type) {
        if ('num' in opt) {
            opt.type = 'num';
        }
        else if ('delay' in opt) {
            opt.type = 'delay';
        }
        else if ('gap' in opt) {
            opt.type = 'gap';
        }
        else if ('batch' in opt) {
            opt.type = 'batch';
            if ('list' in opt) {
                numCall = opt.list.length;
            }
        }
    }
    opt.type = opt.type || 'delay';
    if (opt.type == 'num') {
        if (!opt.num) {
            throw new Error('opt.num not be null!');
        }
    }
    let iTimeout;
    let execFun;
    let execEvtCall = [opt.onExec].filter(Boolean);
    let execEvtRun = [opt.onRun].filter(Boolean);
    let execEvtEnd = [];
    if (opt.type == 'batch' && opt.onEnd) {
        execEvtEnd = [opt.onEnd].filter(Boolean);
    }
    let waitingQueue = [];
    let activeCount = 0;
    const __fun = function (fn) {
        __fun.run(fn);
    };
    const __batchNext = function () {
        if (opt.type == 'batch' && activeCount < opt.batch) {
            const task = waitingQueue.shift();
            if (task) {
                activeCount++;
                Promise.resolve(task())
                    .then((oRetrun) => {
                    execEvtCall.forEach((cb) => {
                        cb && cb(oRetrun, numCall);
                    });
                    activeCount--;
                    __batchNext();
                });
                __batchNext();
            }
            else {
                if (!activeCount) {
                    execEvtEnd.forEach(cb => {
                        cb();
                    });
                }
            }
        }
    };
    if ('list' in opt && opt.list instanceof Array) {
        waitingQueue = [...opt.list];
        __batchNext();
    }
    __fun.clear = function () {
        execFun = undefined;
        waitingQueue = [];
    };
    __fun.close = function () {
        __fun.clear();
        execEvtCall = [];
        execEvtRun = [];
        waitingQueue = [];
        clearTimeout(iTimeout);
    };
    __fun.exec = function () {
        if (iTimeout) {
            clearTimeout(iTimeout);
        }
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
            cb && cb(oRetrun);
        });
    };
    __fun.run = function (fn, arg) {
        numCall++;
        if (opt.type == 'batch') {
            waitingQueue.push(fn);
        }
        else if (opt.type == 'delay' || opt.type == 'num') {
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
                if (execDelay) {
                    clearTimeout(iTimeout);
                    iTimeout = setTimeout(() => {
                        __fun.exec();
                    }, opt.delay);
                }
            }
            else {
                opt.delay = opt.delay || 300;
                if (!iTimeout) {
                    iTimeout = setTimeout(() => {
                        iTimeout = null;
                        __fun.exec();
                    }, opt.delay);
                }
            }
        }
        else if (opt.type == 'gap') {
            opt.gap = opt.gap || 200;
            execFun = fn;
            if (!iTimeout) {
                __fun.exec();
                iTimeout = setTimeout(() => {
                    iTimeout = null;
                }, opt.gap);
            }
            else {
                iTimeout = setTimeout(() => {
                    iTimeout = null;
                    __fun.exec();
                }, opt.gap);
            }
        }
        else if (opt.type == 'wait') {
            execFun = fn;
        }
        execEvtRun.forEach(cb => {
            cb(numCall, arg);
        });
        if (opt.type == 'gap' && numCall == 1) {
            __fun.exec();
        }
        else if (opt.type == 'batch') {
            __batchNext();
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
exports.default=Mcall;
if (module.exports && module.exports.default) {
  const mod = module.exports;
  module.exports = Object.assign(mod.default, mod);
}
