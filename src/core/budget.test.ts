import { describe, expect, it } from 'vitest';
import { floorsText, historySlot, splitUnsent, type FloorFacts } from './budget';

describe('floorsText', () => {
  it('joins runs', () => {
    expect(floorsText([0, 1, 2, 68])).toBe('第 0–2、68 楼');
    expect(floorsText([5])).toBe('第 5 楼');
    expect(floorsText([1, 3, 5, 7])).toBe('第 1、3、5 楼等');
  });
});

describe('historySlot', () => {
  it('reads the number SillyTavern gives a chat message', () => {
    expect(['chatHistory-7', 'toolCall-chatHistory-3', 'dialogueExamples 0', undefined].map(historySlot)).toEqual([7, 3, null, null]);
  });
});

describe('splitUnsent', () => {
  const f = (x: Partial<FloorFacts>) => splitUnsent({ sent: [], oldest: x.sent?.length ? Math.min(...x.sent) : null, hidden: [], blank: [], tools: [], before: 6, full: false, emptied: 0, ...x });
  it('never blames the context when nothing was refused', () => {
    expect(f({ sent: [2, 3, 4, 5] })).toEqual({ hidden: [], other: [], missing: [1] });
  });
  it('names the floors before the oldest one sent, skipping hidden ones', () => {
    expect(f({ sent: [4, 5], hidden: [1], full: true })).toEqual({ hidden: [1], other: [0, 2, 3], missing: [] });
  });
  it('a floor emptied by a regex before the refusal is not blamed on the context', () => {
    expect(f({ sent: [2, 3], before: 4, full: true, emptied: 1 })).toEqual({ hidden: [], other: [0], missing: [1] });
  });
  it('gaps between sent floors are never blamed on the context', () => {
    expect(f({ sent: [2, 3, 5], full: true })).toEqual({ hidden: [], other: [0, 1], missing: [4] });
  });
  it('leaves out empty floors and tool calls', () => {
    expect(f({ sent: [0, 2, 5], blank: [3], tools: [1] })).toEqual({ hidden: [], other: [], missing: [4] });
    expect(f({ sent: [3, 4], before: 5, tools: [1], full: true })).toEqual({ hidden: [], other: [0, 2], missing: [] });
  });
  it('nothing fitted: every floor that is not hidden', () => {
    expect(f({ hidden: [2], before: 4, full: true })).toEqual({ hidden: [2], other: [0, 1, 3], missing: [] });
  });
});
