
interface McallClass {
	(opt?:McallOpt):McallFunc;
    new (opt?:McallOpt):McallFunc;
}

type WaitingQueue = [
    Function,
    any
]

// @ts-ignore
const Mcall:McallClass = function (opt:McallOpt) {
	opt = opt || {};
	let numCall = 0;
	if (!opt.type) {
		if ('num' in opt) {
			opt.type = 'num';
		}else if ('delay' in opt) {
			opt.type = 'delay';
		}else if ('gap' in opt) {
			opt.type = 'gap';
		}else if ('batch' in opt) {
			opt.type = 'batch';
            if ('list' in opt) {
                numCall = (opt.list as []).length;
            }
		}
	} 
	opt.type = opt.type || 'delay';
	if (opt.type == 'num') {
		if (!opt.num) {
			throw new Error('opt.num not be null!');
		}
	}

	let iTimeout:any;
	let iInterval:any;
	let execFun:Function|undefined;
	let execEvtCall:Function[] = [opt.onExec as Function].filter(Boolean);
	let execEvtRun:Function[] = [opt.onRun as Function].filter(Boolean);

    let waitingQueue:Function[] = [];

    let activeCount = 0;


	const __fun:McallFunc = function (fn:Function) {
		__fun.run(fn);
	};
    
    const __batchNext = function() {
        if (opt.type == 'batch' && activeCount < opt.batch && waitingQueue.length > 0) {
            const task = waitingQueue.shift();
            if (task) {
                activeCount++;
                
                Promise.resolve(task())
                    .then((oRetrun) => {
                        execEvtCall.forEach((cb:any) => {
                            cb && cb(oRetrun, numCall);
                        });
                        activeCount--;
                        __batchNext();
                    });
            }

            __batchNext();
        }
    };

    if ('list' in opt && opt.list instanceof Array) {
        waitingQueue = [...opt.list];
        __batchNext();
    }

	__fun.clear = function () {
		execFun = undefined;
	};
	__fun.close = function () {
		__fun.clear();
		execEvtCall = [];
		execEvtRun = [];
		waitingQueue = [];
		clearTimeout(iTimeout);
		clearInterval(iInterval);
	};
	__fun.exec = function () {
        if (iTimeout) {
			clearTimeout(iTimeout);
        }
        let oRetrun:any;

		try {
            if (execFun) {
                oRetrun = execFun();
            }
		} catch (error) {
			throw error;
		}
		execFun = undefined;
		execEvtCall.forEach((cb:any) => {
			cb && cb(oRetrun);
		});
	};
	__fun.run = function (fn:Function, arg?:any) {
        numCall++;

        if (opt.type == 'batch') {
            waitingQueue.push(fn);
        }else if (opt.type == 'delay' || opt.type == 'num') {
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

                    iTimeout = setTimeout(()=>{
                        __fun.exec();
                    }, opt.delay);
                }
			}else{
				opt.delay = opt.delay || 300;
                if (!iTimeout) {
                    iTimeout = setTimeout(()=>{
                        iTimeout = null
                        __fun.exec();
                    }, opt.delay);
                }
			}

		}else if (opt.type == 'gap') {
			opt.gap = opt.gap || 200;
			if (!iInterval) {
				iInterval =  setInterval(__fun.exec, opt.gap);
			}
			execFun = fn;
		} else if (opt.type == 'wait') {
			execFun = fn;
		}

		execEvtRun.forEach(cb=>{
			cb(numCall, arg);
		});
        if (opt.type == 'gap' && numCall == 1) {
            __fun.exec();
        }else if (opt.type == 'batch') {
            __batchNext();
        }
	};
	__fun.on = function (evtName:EvtName, cb:Function) {
		if (evtName == 'exec') {
			execEvtCall.push(cb);
		}else if (evtName == 'run') {
			execEvtRun.push(cb);
		}
	}
	return __fun;
};

type EvtName = 'exec' | 'run';
export default Mcall;

interface McallFunc {
	(exec:Function):void;
	exec:Function;
	run:Function;
	clear:Function;
	close:Function;
	on:(evtName:EvtName, cb:Function) => void;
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
}
