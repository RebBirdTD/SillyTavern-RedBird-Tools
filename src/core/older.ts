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

/**
 * 翻到上一楼 / 下一楼：tops 是每一楼的开头离聊天区顶边多远（负数 = 在上面），从上到下。返回要滚多少，没有可去的楼返回 null。
 * 往上先回到正在看的这一楼的开头，已经在开头（差几像素以内）才去上一楼。
 */
export function stepFloor(tops: readonly number[], dir: -1 | 1, near = 4): number | null {
  if (dir > 0) return tops.find((y) => y > near) ?? null;
  for (let i = tops.length - 1; i >= 0; i--) if (tops[i] < -near) return tops[i];
  return null;
}

/**
 * 翻楼按钮放到正文栏右边：返回按钮右边要超出输入栏多少像素；放不下返回 null。
 * form / chat / edge 是输入栏、聊天区、可用区域的右边界，bar 是聊天区滚动条的宽度。
 * 聊天区只比输入栏宽一点时（别人的美化常见），按钮放到聊天区外面，不压着滚动条。
 */
export function sideOffset(form: number, chat: number, edge: number, bar: number, size = 28, gap = 10): number | null {
  const wide = chat - bar - form >= size + gap + 4;
  const right = (wide ? form : Math.max(form, chat)) + gap + size;
  const limit = (wide ? chat - bar : edge) - 4;
  return right <= limit ? right - form : null;
}
