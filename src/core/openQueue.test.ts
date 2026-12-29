import { expect, test, vi } from 'vitest';
import { OPEN_WAIT_MS, queueOpen } from './openQueue';

const tick = () => new Promise((r) => setTimeout(r, 2));

test('一次只开一个，中间点的不开，只开最后点的', async () => {
  const log: string[] = [];
  const job = (n: string) => async () => { log.push(`${n} 开始`); await tick(); log.push(`${n} 结束`); };
  const a = queueOpen(job('甲'));
  await Promise.resolve(); await Promise.resolve();
  await Promise.all([a, queueOpen(job('乙')), queueOpen(job('丙'))]);
  expect(log).toEqual(['甲 开始', '甲 结束', '丙 开始', '丙 结束']);
});

test('先点的那次能知道后来又点了别的', async () => {
  const seen: boolean[] = [];
  const a = queueOpen(async (latest) => { seen.push(latest()); await tick(); seen.push(latest()); });
  await Promise.resolve(); await Promise.resolve();
  await Promise.all([a, queueOpen(async () => {})]);
  expect(seen).toEqual([true, false]);
});

test('一个出错不影响下一个，错误照样交给点它的地方', async () => {
  const bad = queueOpen(async () => { throw new Error('x'); });
  await expect(bad).rejects.toThrow('x');
  let ran = false;
  await queueOpen(async () => { ran = true; });
  expect(ran).toBe(true);
});

test('上一个一直不结束：等够时间就开下一个', async () => {
  vi.useFakeTimers();
  void queueOpen(() => new Promise(() => {}));
  await vi.advanceTimersByTimeAsync(0);
  let ran = false;
  void queueOpen(async () => { ran = true; });
  await vi.advanceTimersByTimeAsync(OPEN_WAIT_MS - 10);
  expect(ran).toBe(false);
  await vi.advanceTimersByTimeAsync(20);
  expect(ran).toBe(true);
  vi.useRealTimers();
});
