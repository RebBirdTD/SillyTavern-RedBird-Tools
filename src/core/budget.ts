/**
 * 信息流 › 额度：这一轮之前有哪些楼层没发出去，分成「隐藏的」和「没隐藏的」。
 * 隐藏的楼层（楼层上有幽灵图标）酒馆本来就不发；没隐藏却没发的，才需要找原因。
 */
import { t } from '../i18n/i18n';

/** 酒馆给聊天记录编的号：chatHistory-7 → 7（1 是最早的一条；工具调用前面多一截 toolCall-）。不是聊天记录 = null */
export function historySlot(id: unknown): number | null {
  const m = /^(?:toolCall-)?chatHistory-(\d+)$/.exec(String(id ?? ''));
  return m ? Number(m[1]) : null;
}

export interface FloorFacts {
  /** 在输入里找到的楼层 */
  sent: number[];
  /** 找到的楼层里，单独占一条聊天记录的最早一楼（没有 = null） */
  oldest: number | null;
  /** 发的时候隐藏着的楼层 */
  hidden: number[];
  /** 正文本来就是空的楼层：不报告 */
  blank: number[];
  /** 工具调用的楼层：不报告 */
  tools: number[];
  /** 只看这一楼之前的 */
  before: number;
  /** 酒馆放到某一条时放不下，停了：那一条和更早的都没发 */
  full: boolean;
  /** 停下之前，比 oldest 更早、放过了但内容是空的有几条（正则清空了整楼）：这几楼不是放不下 */
  emptied: number;
}

/**
 * 没发的楼分三种：hidden = 隐藏的；cut = 放不下；missing = 只是没找到，不说原因。
 * 酒馆从最新一楼往前放，放不下就停：所以放不下的楼都比找到的最早一楼更早。
 * 第 0 楼是开场白，有的预设本来就不发：不是放不下就不算。
 */
export function splitUnsent({ sent, oldest, hidden, blank, tools, before, full, emptied }: FloorFacts): { hidden: number[]; other: number[]; missing: number[] } {
  const s = new Set(sent), h = new Set(hidden), b = new Set(blank), tool = new Set(tools);
  const out = { hidden: hidden.filter((i) => i < before && !s.has(i)), other: [] as number[], missing: [] as number[] };
  let left = emptied;
  for (let i = before - 1; i >= 0; i--) {
    if (h.has(i) || s.has(i) || tool.has(i)) continue;
    const early = oldest === null || i < oldest;
    if (full && early && left <= 0) { if (!b.has(i)) out.other.unshift(i); continue; }
    if (early) left--;
    if (i > 0 && !b.has(i)) out.missing.unshift(i);
  }
  return out;
}

/** [1,2,3,5,8,9] → 「第 1–3、5、8–9 楼」；段太多时只写前三段。 */
export function floorsText(floors: number[]): string {
  const parts: string[] = [];
  for (let i = 0; i < floors.length; ) {
    let j = i;
    while (j + 1 < floors.length && floors[j + 1] === floors[j] + 1) j++;
    parts.push(i === j ? `${floors[i]}` : `${floors[i]}–${floors[j]}`);
    i = j + 1;
  }
  const list = parts.slice(0, 3).join(t('、'));
  return parts.length > 3 ? t('第 {list} 楼等', { list, n: floors.length }) : t('第 {list} 楼', { list, n: floors.length });
}
