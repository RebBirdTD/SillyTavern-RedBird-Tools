/**
 * 打开聊天要排队，一次只开一个；等的时候又点了别的，中间的不开，只开最后点的。
 * 两个一起开的话，酒馆 1.19 会把先点的那段内容放进后点的存档名下，下次保存就写错文件。
 * 聊天一显示出来就轮到下一个，不等插件各自准备完：那要多等几秒，其中一个卡住的话后面都打不开。
 */
export interface Turn {
  /** false = 玩家已经又点了别的 */
  latest: () => boolean;
  /** 要开的聊天已经显示出来了 */
  shown: () => boolean;
  /** 显示出来时完成 */
  ready: Promise<void>;
  /** 这次要整个做完才轮到下一个（显示出来以后还要写卡，写到一半换卡会写错地方） */
  hold: () => void;
}

let seq = 0;
let last: Promise<unknown> = Promise.resolve();
/** 现在这个是什么时候开始的 */
let since = 0;
let current: { there: () => boolean; show: () => void } | null = null;

/** 断网时读聊天可能一直不结束，最多等这么久。手机网慢时读长存档要十几秒，不能太短 */
export const OPEN_WAIT_MS = 60000;

/** 队尾的还没做完。前面卡住、已经超时放行的不算 */
let busy = false;

/** 等前一个做完，或等够时间（从它开始做的时候算） */
async function myTurn(before: Promise<unknown>): Promise<void> {
  let done = false;
  const end = before.then(() => { done = true; });
  // 等的时候前面可能换成了另一个，时间要跟着重新算
  while (!done && since + OPEN_WAIT_MS > Date.now()) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([end, new Promise((r) => { timer = setTimeout(r, since + OPEN_WAIT_MS - Date.now()); })]);
    clearTimeout(timer);
  }
}

/** 排到队尾 */
function enter(work: Promise<unknown>): void {
  busy = true;
  const mine: Promise<unknown> = work.catch(() => {}).then(() => { if (last === mine) busy = false; });
  last = mine;
}

/** there() = 酒馆现在开着的就是要开的那个。返回 false = 等的时候玩家又点了别的，没有开 */
export function queueOpen(there: () => boolean, job: (turn: Turn) => Promise<unknown>): Promise<boolean> {
  const mine = ++seq;
  const latest = () => mine === seq;
  const before = last;
  let shown = false;
  let held = false;
  let show = () => {};
  let release = () => {};
  const ready = new Promise<void>((r) => { show = () => { shown = true; r(); if (!held) release(); }; });
  const released = new Promise<void>((r) => { release = r; });
  const run = (async () => {
    await myTurn(before);
    if (!latest()) return false;
    since = Date.now();
    current = { there, show };
    await job({ latest, shown: () => shown, ready, hold: () => { held = true; } });
    return true;
  })();
  enter(Promise.race([run, released]));
  return run;
}

/** 酒馆画好了一段聊天（换聊天的事件里最先调用） */
export function chatShown(): void {
  if (current?.there()) current.show();
}

/** 删存档、改存档名：做完之前不打开别的。先用 opensBusy 问过再做，不要让玩家确认过的事在后面排队：等到的时候存档可能已经不是那个了 */
export function runAlone<T>(work: () => Promise<T>): Promise<T> {
  const mine = myTurn(last).then(() => { since = Date.now(); return work(); });
  enter(mine);
  return mine;
}

/** 有聊天正在打开或排队，再点要等。卡住超过时限的不算 */
export const opensBusy = (): boolean => busy && since + OPEN_WAIT_MS > Date.now();

/** 玩家做了别的（回首页等）：还在排队的不开了 */
export function cancelQueued(): void { seq++; }
