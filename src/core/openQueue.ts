/**
 * 打开聊天要排队，一次只开一个；等的时候又点了别的，中间的不开，只开最后点的。
 * 两个一起开的话，酒馆 1.19 会把先点的那段内容放进后点的存档名下，下次保存就写错文件。
 */
let seq = 0;
let last: Promise<unknown> = Promise.resolve();

/** 上一个最多等这么久：断网时它可能一直不结束，不能让后面的都打不开 */
export const OPEN_WAIT_MS = 15000;

/** job 收到的 latest() 是 false 时，玩家已经又点了别的，后面还会再开，能停就停 */
export function queueOpen(job: (latest: () => boolean) => Promise<unknown>): Promise<void> {
  const mine = ++seq;
  const latest = () => mine === seq;
  const before = last;
  const run = (async () => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([before, new Promise((r) => { timer = setTimeout(r, OPEN_WAIT_MS); })]);
    clearTimeout(timer);
    if (latest()) await job(latest);
  })();
  last = run.catch(() => {});
  return run;
}
