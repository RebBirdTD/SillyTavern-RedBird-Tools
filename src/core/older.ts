/** 自动往前加载几楼：已经显示 shown 楼，每次 step 楼，一共最多自动显示到 max 楼（0 = 不再自动加载） */
export const autoCount = (shown: number, step: number, max: number): number => Math.max(0, Math.min(step, max - shown));

/**
 * 消息增减以后要重排哪些：新加的都在最前面（往前加载旧楼层）时，只排新加的；别的情况「最后一条」可能变了，整段重排（null）。
 * ids 是现在从上到下的消息，added 是新加的，removed 是这次有没有拿掉消息。
 */
export function prepended<T>(all: readonly T[], added: ReadonlySet<T>, removed: boolean): T[] | null {
  if (removed || !added.size || added.size >= all.length) return null;
  const head = all.slice(0, added.size);
  return head.every((x) => added.has(x)) ? head : null;
}
