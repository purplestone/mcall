/**
 * mcall · 轻量级函数调用管理工具
 * delay / num / gap / batch / wait
 */
const MAXT = 2 ** 31 - 1;
const EVT_NAMES = ['run', 'exec', 'execAfter', 'execDone', 'drop', 'end', 'error', 'close'];
const LSN_KEYS = EVT_NAMES.map(n => 'on' + n[0].toUpperCase() + n.slice(1));
const GENERIC = new Set(['maxWait', 'leading', 'opt', ...LSN_KEYS]);
const MODES = ['delay', 'num', 'gap', 'batch', 'wait'];

export class McallError extends Error {
  constructor(message, code = 'MCALL_INVALID_OPTION') {
    super(message);
    this.name = 'McallError';
    this.code = code;
  }
}
const fail = (m, code) => { throw new McallError(m, code); };

/** 相对 setTimeout（一次性 arm），超长时长分段续期 */
function armTimer(fn, ms) {
  if (ms === Infinity) return null;
  let t;
  const step = left => { t = setTimeout(() => (left > MAXT ? step(left - MAXT) : fn()), Math.min(left, MAXT)); };
  step(ms);
  return { clear: () => clearTimeout(t), unref: () => t && t.unref && t.unref() };
}

function inferMode(src) {
  const m = MODES.filter(k => k in src);
  if (m.length <= 1) return m[0] || 'delay';
  if (m.length === 2 && m.includes('delay')) {
    const other = m.find(k => k !== 'delay');
    if (other === 'gap') return 'delay'; // {delay, gap} → delay 模式，gap 作为 maxWait
    if (other === 'batch') return 'batch';
    if (other === 'num') return 'num';
  }
  return fail('conflicting mode params: ' + m.join(', '));
}

/** 参数归一化：cur 为空 = 创建；cur 存在 = set()（不允许改 type） */
function normalize(raw, cur) {
  const src = raw == null ? {} : raw;
  if (typeof src !== 'object') fail('options must be an object');
  let mode;
  if (cur) {
    if ('type' in src) fail('type cannot be changed by set()');
    mode = cur.mode;
  } else mode = src.type || inferMode(src);
  if (!MODES.includes(mode)) fail(`invalid type: ${mode}`);

  const alias = mode === 'delay' ? 'gap' : (mode === 'num' || mode === 'batch') ? 'delay' : null;
  for (const k of Object.keys(src)) {
    if (k === 'type' || k === mode || k === alias) continue;
    if (k === 'maxWait') { if (mode === 'gap') fail('maxWait is not supported in gap mode'); continue; }
    if (GENERIC.has(k)) continue;
    fail(`unknown option key "${k}" for mode "${mode}"`);
  }
  if (mode === 'wait' && 'wait' in src && 'maxWait' in src) fail('"wait" and "maxWait" cannot be used together');
  if (alias && alias in src && 'maxWait' in src) fail(`"${alias}" and "maxWait" cannot be used together`);

  const out = cur ? { ...cur } : { mode, leading: false, pending: 'replace', cycle: 'run' };
  if ('maxWait' in src || (alias && alias in src) || (mode === 'wait' && 'wait' in src)) {
    const mw = 'maxWait' in src ? src.maxWait : (alias && alias in src) ? src[alias] : src.wait;
    if (typeof mw !== 'number' || Number.isNaN(mw) || mw < 0) fail('maxWait must be >= 0 or Infinity');
    out.maxWait = mw;
  }
  if (!cur && !('maxWait' in out)) out.maxWait = (mode === 'batch' || mode === 'wait') ? Infinity : 2000;

  if (mode === 'delay') {
    if ('delay' in src) { if (!(src.delay > 0)) fail('delay must be > 0'); out.delay = src.delay; }
    else if (!cur) out.delay = 300;
  } else if (mode === 'num') {
    if ('num' in src) { if (!Number.isInteger(src.num) || src.num < 1) fail('num must be a positive integer'); out.num = src.num; }
    else if (!cur) fail('num is required in num mode');
  } else if (mode === 'gap') {
    if ('gap' in src) { if (!(src.gap > 0)) fail('gap must be > 0'); out.gap = src.gap; }
    else if (!cur) out.gap = 200;
  } else if (mode === 'batch') {
    if ('batch' in src) { if (!Number.isInteger(src.batch) || src.batch < 1) fail('batch must be a positive integer'); out.batch = src.batch; }
    else if (!cur) fail('batch is required in batch mode');
  }
  if ('leading' in src) {
    if (mode === 'batch') fail('leading is not supported in batch mode');
    if (typeof src.leading !== 'boolean') fail('leading must be a boolean');
    out.leading = src.leading;
  } else if (!cur && mode === 'gap') out.leading = true;
  if ('opt' in src && src.opt !== undefined) {
    if (typeof src.opt !== 'object' || src.opt === null) fail('opt must be an object');
    for (const k of Object.keys(src.opt)) if (k !== 'pending' && k !== 'cycle') fail(`unknown opt key "${k}"`);
    if ('pending' in src.opt) {
      if (src.opt.pending !== 'replace' && src.opt.pending !== 'save') fail('opt.pending must be "replace" or "save"');
      out.pending = src.opt.pending;
    }
    if ('cycle' in src.opt) {
      if (src.opt.cycle !== 'run' && src.opt.cycle !== 'open') fail('opt.cycle must be "run" or "open"');
      out.cycle = src.opt.cycle;
    }
  }
  for (const k of LSN_KEYS) {
    if (k in src) {
      if (src[k] != null && typeof src[k] !== 'function') fail(`${k} must be a function`);
      out[k] = src[k];
    }
  }
  return out;
}

function makeEvt(name, props) {
  const evt = {};
  for (const k in props) {
    if (k === 'result' || k === 'pending') continue;
    evt[k] = props[k];
  }
  Object.defineProperty(evt, 'type', { value: name, enumerable: true });
  if ('result' in props) Object.defineProperty(evt, 'result', { value: props.result, enumerable: true });
  if ('pending' in props) {
    const arr = Object.freeze(props.pending.map(x => Object.freeze({ fn: x.fn, arg: x.arg })));
    Object.defineProperty(evt, 'pending', { value: arr, enumerable: true });
  }
  return evt;
}

function create(input) {
  const opt = normalize(input, null);
  const lsn = {}; EVT_NAMES.forEach(n => (lsn[n] = []));
  const optCbs = {};

  let pending = [], active = 0, count = 0, closed = false, paused = false, blocked = false;
  let winOpen = false, led = false, consumed = false, endPending = false, shouldEnd = false;
  let clearIntent = false, setIntent = null, batchConsumed = false;
  let delayT = null, maxWaitT = null, gapT = null;
  let errors = [], unlistened = [];
  let doneP = null, doneRes = null, inEvent = 0;
  const timeouts = new Set();

  function applyLsn(next) {
    for (const n of EVT_NAMES) {
      const k = 'on' + n[0].toUpperCase() + n.slice(1);
      if (!(k in next) || next[k] === optCbs[n]) continue;
      const old = optCbs[n];
      if (old) { const i = lsn[n].indexOf(old); if (i >= 0) lsn[n].splice(i, 1); }
      optCbs[n] = next[k];
      if (next[k]) lsn[n].push(next[k]);
    }
  }
  applyLsn(opt);

  /** 派发事件，返回监听器返回值列表 */
  function emit(name, evt) {
    const arr = lsn[name];
    if (!arr.length) return [];
    const rets = [];
    inEvent++;
    try {
      for (const cb of arr.slice()) {
        try { rets.push(cb(evt)); }
        catch (e) {
          if (name === 'error') console.error(e); // error 监听自身抛错：兜底，不递归
          else reportInternal(e, evt.fn, evt.arg); // 内部诊断：注册 error 监听时派发，未注册时 console.error
        }
      }
    } finally { inEvent--; }
    return rets;
  }
  /** 库内部诊断：注册 error 监听时派发 error，未注册时 console.error；不计入 end.errors */
  function reportInternal(error, fn, arg) {
    if (lsn.error.length) emit('error', makeEvt('error', { error, fn, arg }));
    else console.error(error);
  }
  const guard = () => { if (inEvent) fail('reentrant call inside event callback (use task.next())', 'MCALL_REENTRANT'); };
  const assertOpen = () => { if (closed) fail('mcall instance is closed'); };
  const dropOne = (it, reason) => emit('drop', makeEvt('drop', { fn: it.fn, arg: it.arg, result: reason }));

  function handleErr(e, fn, arg, isAsync, report = true) {
    errors.push(e);
    if (lsn.error.length) emit('error', makeEvt('error', { error: e, fn, arg }));
    else if (report) unlistened.push({ e, async: !!isAsync });
  }
  /** 未监听错误的默认上报（在收尾之后） */
  function flushUn(list) {
    if (!list.length) return;
    if (opt.mode === 'batch') {
      const errs = list.map(x => x.e);
      setTimeout(() => { throw errs.length > 1 ? new AggregateError(errs) : errs[0]; }, 0);
      return;
    }
    for (const x of list) if (x.async) { const e = x.e; queueMicrotask(() => Promise.reject(e)); }
    const sync = list.find(x => !x.async);
    if (sync) throw sync.e;
  }

  function dispatchEnd() {
    endPending = false; consumed = false;
    const errs = errors; errors = [];
    const un = unlistened; unlistened = [];
    emit('end', makeEvt('end', errs.length ? { errors: errs } : {}));
    if (doneRes) { const res = doneRes; doneP = null; doneRes = null; res(task); }
    return () => flushUn(un);
  }
  function maybeEnd(explicit) {
    if (opt.mode === 'batch') {
      if (batchConsumed && !pending.length && !active) { batchConsumed = false; dispatchEnd()(); }
      return;
    }
    if (winOpen || closed) return;
    if (active) { if (explicit || consumed || endPending) endPending = true; return; }
    if (explicit || consumed || endPending) dispatchEnd()();
  }

  function closeWindow() {
    winOpen = false;
    count = 0;
    if (delayT) { delayT.clear(); delayT = null; }
    if (maxWaitT) { maxWaitT.clear(); maxWaitT = null; }
    if (gapT) { gapT.clear(); gapT = null; }
  }
  function openWindow() {
    winOpen = true; led = false; consumed = false;
    if (opt.mode === 'delay') delayT = armTimer(() => { delayT = null; onTimer(); }, opt.delay);
    else if (opt.mode === 'gap') gapT = armTimer(() => { gapT = null; onTimer(); }, opt.gap);
    const mw = opt.maxWait;
    if (opt.mode !== 'gap' && mw !== Infinity && mw > 0)
      maxWaitT = armTimer(() => { maxWaitT = null; onTimer(); }, opt.mode === 'delay' ? opt.delay + mw : mw);
  }
  function onTimer() {
    if (closed) return;
    if (paused) { shouldEnd = true; return; } // paused：只记结束意图，不消费不关窗
    settle(true);
  }

  /** 调用 fn(arg)：不绑定 this；返回 execAfter 事件 */
  function callFn(fn, arg, token) {
    const clearTok = () => { if (token && token.t) { token.t.clear(); timeouts.delete(token.t); token.t = null; } };
    let r;
    try { r = fn(arg); }
    catch (e) {
      handleErr(e, fn, arg, false); // 同步 throw：error 在 execAfter 之前
      const evt = makeEvt('execAfter', { fn, arg, error: e });
      emit('execAfter', evt);
      emit('execDone', makeEvt('execDone', { fn, arg, error: e }));
      if (token) { token.done = true; clearTok(); active--; schedule(); } else maybeEnd(endPending);
      return evt;
    }
    const evt = makeEvt('execAfter', { fn, arg, result: r });
    emit('execAfter', evt); // 不等异步
    if (r && typeof r.then === 'function') {
      if (!token) active++;
      const st = (res, errv) => {
        if (token) { if (token.done) return; token.done = true; }
        clearTok();
        if (closed) return; // close 后结果静默丢弃
        active--;
        if (errv !== undefined) handleErr(errv, fn, arg, true); // 异步 reject：error 在 execDone 之前
        emit('execDone', makeEvt('execDone', errv !== undefined ? { fn, arg, error: errv } : { fn, arg, result: res }));
        if (token) schedule(); else maybeEnd(endPending);
      };
      r.then(v => st(v), e => st(undefined, e));
    } else {
      emit('execDone', makeEvt('execDone', { fn, arg, result: r }));
      if (token) { token.done = true; clearTok(); active--; schedule(); } else maybeEnd(endPending);
    }
    return evt;
  }

  /** exec 结算：end=true 关窗；keepCount=true（leading 消费）不清 num 计数 */
  function settle(end, keepCount) {
    if (paused) { if (end) shouldEnd = true; return 'paused'; }
    if (!pending.length) {
      if (end) { closeWindow(); maybeEnd(true); }
      return undefined;
    }
    const items = pending; pending = [];
    if (!keepCount) count = 0;
    const last = items[items.length - 1];
    const props = { fn: last.fn, arg: last.arg };
    if (opt.pending === 'save' && lsn.exec.length) props.pending = items.map(it => ({ fn: it.fn, arg: it.arg }));
    const rets = emit('exec', makeEvt('exec', props));

    // exec 返回值：最后一个有效值生效；非法值忽略并派发 error 事件（未注册 error 监听时 console.error）
    let pick, decided = false;
    for (const r of rets) {
      if (r === undefined) continue;
      if (r === false) { pick = false; decided = true; continue; }
      if (typeof r === 'number') {
        if (Number.isInteger(r) && r >= 0 && r < items.length) { pick = { i: r }; decided = true; }
        else reportInternal(new Error('[mcall] invalid exec return: ' + String(r)), last.fn, last.arg);
      } else if (Array.isArray(r)) {
        const f = r[0];
        if (f == null) { pick = { arg: r[1] }; decided = true; }              // [null, arg] 只换 arg
        else if (typeof f === 'function') { pick = { fn: f, arg: r[1] }; decided = true; } // [fn, arg] 整体替换
        else reportInternal(new Error('[mcall] invalid exec return: ' + String(r)), last.fn, last.arg);
      } else reportInternal(new Error('[mcall] invalid exec return: ' + String(r)), last.fn, last.arg);
    }

    let ret;
    if (pick === false) {
      items.forEach(it => dropOne(it, 'false-exec'));
      count = 0;
      ret = false;
    } else {
      let target;
      if (!decided) target = last;
      else if (pick.fn) target = { fn: pick.fn, arg: pick.arg };
      else if (pick.i !== undefined) target = items[pick.i];
      else target = { fn: last.fn, arg: pick.arg };
      const reason = decided ? 'replaced-exec' : 'replaced-run';
      items.forEach(it => { if (it !== target) dropOne(it, reason); });
      ret = callFn(target.fn, target.arg); // 注入条目不经 run/onRun、不计 num
    }
    if (end) { closeWindow(); maybeEnd(true); } else maybeEnd(false);
    return ret;
  }

  /** batch 调度：not paused · active < batch · queue 非空 */
  function schedule() {
    if (opt.mode !== 'batch' || closed) return;
    while (!paused && active < opt.batch && pending.length) {
      const it = pending.shift();
      active++;
      const token = { done: false, t: null };
      if (opt.maxWait !== Infinity && opt.maxWait > 0) {
        token.t = armTimer(() => {
          if (token.done || closed) return;
          token.done = true; timeouts.delete(token.t); token.t = null;
          active--; // 只释放槽位，不终止函数
          handleErr(new McallError('batch task timeout', 'MCALL_TIMEOUT'), it.fn, it.arg, false, false);
          schedule();
        }, opt.maxWait);
        timeouts.add(token.t);
      }
      callFn(it.fn, it.arg, token);
    }
    maybeEnd(false);
  }

  function run(fn, arg) {
    assertOpen(); guard();
    if (typeof fn !== 'function') fail('run: fn must be a function');
    if (paused && blocked) return false; // block：完全忽略，无任何事件
    if (emit('run', makeEvt('run', { fn, arg })).some(r => r === false)) {
      dropOne({ fn, arg }, 'false-run'); // 不入队、不计数、不开窗
      return true;
    }
    count++;
    if (opt.mode === 'batch') { pending.push({ fn, arg }); batchConsumed = true; schedule(); return true; }
    consumed = true;
    if (opt.pending === 'save') pending.push({ fn, arg });
    else { if (pending.length) dropOne(pending[0], 'replaced-run'); pending = [{ fn, arg }]; }
    if (paused) { // 不开窗、不 arm、不 reset
      if (opt.mode === 'num' && count >= opt.num) shouldEnd = true;
      return true;
    }
    if (!winOpen) openWindow();
    else if (opt.mode === 'delay') { // 只有 delay 计时器随后续 run 重置
      if (delayT) delayT.clear();
      delayT = armTimer(() => { delayT = null; onTimer(); }, opt.delay);
    } else if ((opt.mode === 'num' || opt.mode === 'wait') && opt.cycle === 'run') {
      // cycle:'run'（默认）：后续成功入队重置 maxWait；'open' 只在开窗时 arm 一次
      if (maxWaitT) { maxWaitT.clear(); maxWaitT = null; }
      const mw = opt.maxWait;
      if (mw !== Infinity && mw > 0) maxWaitT = armTimer(() => { maxWaitT = null; onTimer(); }, mw);
    }
    if (opt.mode === 'num' && count >= opt.num) { settle(true); return true; }
    if (opt.leading && !led) { led = true; settle(false, true); } // leading 消费：不关窗、不清计数
    return true;
  }

  function exec(endOpt) {
    assertOpen(); guard();
    if (opt.mode === 'batch') fail('exec() is not supported in batch mode', 'MCALL_BATCH_EXEC_UNSUPPORTED');
    let end = false;
    if (endOpt !== undefined) {
      if (endOpt !== 'end' && !(endOpt && typeof endOpt === 'object' && endOpt.type === 'end')) fail('exec: invalid option');
      end = true;
    }
    return settle(end);
  }
  function pause(mode) {
    assertOpen(); guard();
    if (mode !== undefined) {
      if (mode !== 'block' && !(mode && typeof mode === 'object' && mode.type === 'block')) fail('pause: invalid option');
      blocked = true;
    }
    paused = true;
    return task;
  }
  function doClear() {
    pending.splice(0).forEach(it => dropOne(it, 'cleared'));
    closeWindow();
    maybeEnd(true); // 显式指令：空闲实例同样 end
  }
  function doSet(raw) {
    const next = normalize(raw, opt); // ① 先校验（失败零副作用）
    try { settle(true); }             // ② 按旧参数 flush
    finally { Object.assign(opt, next); applyLsn(next); } // ③ 应用新参数
  }
  function resume() {
    assertOpen(); guard();
    if (!paused) return task;
    paused = false; blocked = false;
    if (opt.mode === 'batch') { schedule(); return task; }
    if (setIntent) { const s = setIntent; setIntent = null; doSet(s); return task; }
    if (clearIntent) { clearIntent = false; doClear(); return task; }
    if (shouldEnd) { shouldEnd = false; settle(true); return task; }
    if (pending.length && !winOpen) openWindow(); // 起点 = resume 时刻
    settle(false); // 走一次 exec 结算（可被监听决定）
    return task;
  }

  const task = function (fn, arg) { return task.run(fn, arg); };
  Object.setPrototypeOf(task, Mcall.prototype);

  task.run = run;
  task.exec = exec;
  task.done = () => { assertOpen(); if (!doneP) doneP = new Promise(res => (doneRes = res)); return doneP; };
  task.pause = pause;
  task.resume = resume;
  task.isPaused = () => { assertOpen(); return paused; };
  task.next = (fn, arg) => { assertOpen(); queueMicrotask(() => { if (!closed) run(fn, arg); }); return task; };
  task.cancel = (fn, arg) => {
    assertOpen(); guard();
    let hit = false;
    pending = pending.filter(it => {
      if (it.fn === fn && it.arg === arg) { hit = true; dropOne(it, 'cancelled'); return false; }
      return true;
    });
    if (opt.mode === 'batch') maybeEnd(false); // 不重置计时、不关窗
    return hit;
  };
  task.clear = () => {
    assertOpen(); guard();
    if (opt.mode === 'batch') { pending.splice(0).forEach(it => dropOne(it, 'cleared')); batchConsumed = true; maybeEnd(false); return task; }
    if (paused) { clearIntent = true; return task; } // 只记录意图
    doClear();
    return task;
  };
  task.set = raw => {
    assertOpen(); guard();
    if (opt.mode === 'batch') { const next = normalize(raw, opt); Object.assign(opt, next); applyLsn(next); return task; } // 立即生效，不 flush
    if (paused) { setIntent = raw; return task; }
    doSet(raw);
    return task;
  };
  task.close = () => {
    if (closed) return task; // 幂等；close 事件回调中可再次调用
    guard();
    closed = true; paused = false; blocked = false;
    pending.splice(0).forEach(it => dropOne(it, 'closed'));
    closeWindow();
    for (const h of timeouts) h.clear(); // 停止全部计时器（含单任务超时）
    timeouts.clear();
    endPending = false;
    const report = dispatchEnd(); // 强制 end：不等 active
    emit('close', makeEvt('close', {}));
    report(); // 未监听错误在 close 之后上报
    return task;
  };
  task.isClosed = () => closed;
  task.size = () => { assertOpen(); return pending.length; };
  task.stats = () => {
    assertOpen();
    return {
      mode: opt.mode, paused, closed,
      windowOpen: opt.mode === 'batch' ? pending.length + active > 0 : winOpen,
      pending: pending.length, active,
    };
  };
  task.on = (name, cb) => {
    assertOpen();
    if (!lsn[name]) fail(`on: unknown event "${name}"`);
    if (typeof cb !== 'function') fail('on: cb must be a function');
    lsn[name].push(cb); // 不去重
    return task;
  };
  task.off = (name, cb) => {
    assertOpen();
    if (!lsn[name]) fail(`off: unknown event "${name}"`);
    const i = lsn[name].indexOf(cb);
    if (i >= 0) lsn[name].splice(i, 1); // 未注册静默
    return task;
  };
  return task;
}

/** 可 new 也可直接调用；实例本身是函数，调用等价 run(fn, arg) */
function Mcall(input) { return create(input); }

export default Mcall;
