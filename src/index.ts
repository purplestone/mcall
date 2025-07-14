
interface McallClass {
	(opt?:McallOpt):McallFunc;
    new (opt?:McallOpt):McallFunc;
}
 
// @ts-ignore
const Mcall:McallClass = function (opt:McallOpt) {
	opt = opt || {};
	if (!opt.type) {
		// @ts-ignore
		if (opt.num) {
			opt.type = 'num';
		// @ts-ignore
		}else if (opt.delay) {
			opt.type = 'delay';
		// @ts-ignore
		}else if (opt.gap) {
			opt.type = 'gap';
		}
	} 
	opt.type = opt.type || 'delay';
	if (opt.type == 'num') {
		if (!opt.num) {
			throw new Error('opt.num not is null!');
		}
	}

	let iTimeout:number;
	let iInterval:any;
	let execFun:Function|undefined;
	let numCall = 0;
	let execEvtCall = [opt.exec].filter(Boolean);
	let execEvtRun:Function[] = [];



	const __fun:McallFunc = function (fn:Function) {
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
			cb && cb(oRetrun, numCall);
		});
	};
	__fun.run = function (fn:Function) {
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
			}else{
				opt.delay = opt.delay || 300;
			}

			if (execDelay) {
				clearTimeout(iTimeout);
				iTimeout = setTimeout(__fun.exec, opt.delay);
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
			cb(numCall);
		});
        if (opt.type == 'gap' && numCall == 1) {
            __fun.exec();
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
}
