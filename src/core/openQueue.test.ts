import { afterEach, expect, test, vi } from 'vitest';
import { cancelQueued, chatShown, OPEN_WAIT_MS, opensBusy, queueOpen, runAlone } from './openQueue';

const tick = (ms = 2) => new Promise((r) => setTimeout(r, ms));
const no = () => false;
afterEach(() => { vi.useRealTimers(); });

test('删存档等正在开的开完，删完才开下一个', async () => {
  const log: string[] = [];
  const job = (n: string) => async () => { log.push(`${n} 开始`); await tick(); log.push(`${n} 结束`); };
  void queueOpen(no, job('甲'));
  await tick(0);
  const del = runAlone(job('删'));
  expect(opensBusy()).toBe(true);
  await Promise.all([del, queueOpen(no, job('乙'))]);
  expect(log).toEqual(['甲 开始', '甲 结束', '删 开始', '删 结束', '乙 开始', '乙 结束']);
  await tick();
  expect(opensBusy()).toBe(false);
});

test('一次只开一个，中间点的不开，只开最后点的', async () => {
  const log: string[] = [];
  const job = (n: string) => async () => { log.push(`${n} 开始`); await tick(); log.push(`${n} 结束`); };
  const a = queueOpen(no, job('甲'));
  await tick(0);
  expect(await Promise.all([a, queueOpen(no, job('乙')), queueOpen(no, job('丙'))])).toEqual([true, false, true]);
  expect(log).toEqual(['甲 开始', '甲 结束', '丙 开始', '丙 结束']);
});

test('先点的那次能知道后来又点了别的', async () => {
  const seen: boolean[] = [];
  const a = queueOpen(no, async (t) => { seen.push(t.latest()); await tick(); seen.push(t.latest()); });
  await tick(0);
  await Promise.all([a, queueOpen(no, async () => {})]);
  expect(seen).toEqual([true, false]);
});

test('一个出错不影响下一个，错误照样交给点它的地方', async () => {
  await expect(queueOpen(no, async () => { throw new Error('x'); })).rejects.toThrow('x');
  expect(await queueOpen(no, async () => {})).toBe(true);
});

test('聊天显示出来就开下一个，不等插件；显示的是别的聊天不算', async () => {
  let there = false;
  let shown = false;
  void queueOpen(() => there, async (t) => { await t.ready; shown = t.shown(); await new Promise(() => {}); });
  await tick(0);
  let ran = false;
  void queueOpen(no, async () => { ran = true; });
  chatShown(); await tick();
  expect(ran).toBe(false);
  there = true; chatShown(); await tick();
  expect([shown, ran]).toEqual([true, true]);
});

test('回首页以后，还在排队的不开', async () => {
  const a = queueOpen(no, () => tick());
  await tick(0);
  const b = queueOpen(no, async () => { throw new Error('不该开'); });
  cancelQueued();
  expect(await Promise.all([a, b])).toEqual([true, false]);
});

test('一直读不完：等够时间就开下一个', async () => {
  vi.useFakeTimers();
  void queueOpen(no, () => new Promise(() => {}));
  await vi.advanceTimersByTimeAsync(0);
  let ran = false;
  void queueOpen(no, async () => { ran = true; });
  await vi.advanceTimersByTimeAsync(OPEN_WAIT_MS - 10);
  expect(ran).toBe(false);
  await vi.advanceTimersByTimeAsync(20);
  expect(ran).toBe(true);
});

test('说了要整个做完的：显示出来也不放行，做完才轮到下一个', async () => {
  let there = false;
  let finish = () => {};
  void queueOpen(() => there, async (t) => { t.hold(); await new Promise<void>((r) => { finish = r; }); });
  await tick(0);
  let ran = false;
  const b = queueOpen(no, async () => { ran = true; });
  there = true; chatShown(); await tick();
  expect(ran).toBe(false);
  finish(); await b;
  expect(ran).toBe(true);
});

test('删除失败：错误交给点它的地方，后面照常', async () => {
  await expect(runAlone(async () => { throw new Error('x'); })).rejects.toThrow('x');
  expect(await queueOpen(no, async () => {})).toBe(true);
});

test('等的时间从前一个开始打开时算：早就卡住的，不用再等满一次', async () => {
  vi.useFakeTimers();
  void queueOpen(no, () => new Promise(() => {}));
  await vi.advanceTimersByTimeAsync(OPEN_WAIT_MS + 1000);
  let ran = false;
  void queueOpen(no, async () => { ran = true; });
  await vi.advanceTimersByTimeAsync(5);
  expect(ran).toBe(true);
});

test('排在后面的，时间从紧挨着的前一个开始做时算：删到一半不会开别的', async () => {
  vi.useFakeTimers();
  await vi.advanceTimersByTimeAsync(OPEN_WAIT_MS * 2);
  const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  void queueOpen(no, () => wait(OPEN_WAIT_MS - 200));
  await vi.advanceTimersByTimeAsync(0);
  let deleted = false;
  void runAlone(async () => { await wait(5000); deleted = true; });
  let seen: boolean | null = null;
  void queueOpen(no, async () => { seen = deleted; });
  await vi.advanceTimersByTimeAsync(OPEN_WAIT_MS + 1000);
  expect(seen).toBe(null);
  await vi.advanceTimersByTimeAsync(5000);
  expect(seen).toBe(true);
});

test('前一个卡死，后面排着两个：放行时也一个一个来', async () => {
  vi.useFakeTimers();
  await vi.advanceTimersByTimeAsync(OPEN_WAIT_MS * 4);
  const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  void queueOpen(no, () => new Promise(() => {}));
  await vi.advanceTimersByTimeAsync(0);
  const log: string[] = [];
  void runAlone(async () => { log.push('删 开始'); await wait(3000); log.push('删 结束'); });
  void queueOpen(no, async () => { log.push('开'); });
  await vi.advanceTimersByTimeAsync(OPEN_WAIT_MS + 5000);
  expect(log).toEqual(['删 开始', '删 结束', '开']);
});

test('前面卡住的超时以后，后面的开好了就不算忙', async () => {
  vi.useFakeTimers();
  await vi.advanceTimersByTimeAsync(OPEN_WAIT_MS * 8);
  void queueOpen(no, () => new Promise(() => {}));
  await vi.advanceTimersByTimeAsync(0);
  expect(opensBusy()).toBe(true);
  await vi.advanceTimersByTimeAsync(OPEN_WAIT_MS + 1);
  expect(opensBusy()).toBe(false);
  void queueOpen(no, async () => {});
  await vi.advanceTimersByTimeAsync(5);
  expect(opensBusy()).toBe(false);
});
