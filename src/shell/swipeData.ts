/** 「切换回复」窗口的数据和操作：换回复、开分支、删回复都用酒馆自己的函数。界面在 Swipes.tsx。 */
import { signal } from '@preact/signals';
import { ctx, stModule } from '../st/st';

/** 正在看哪一楼的回复 */
export const swipesOf = signal<number | null>(null);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let picker: any = null;

/** 酒馆 1.20 才有按楼层换回复的功能；更早的版本没有这个文件，就不提供这个窗口 */
export async function loadSwipePicker(): Promise<void> {
  if (document.querySelector('#message_template .mes_swipe_picker')) picker = await stModule('/scripts/swipe-picker.js');
}

/** 这一楼有没有别的回复可看。-1：只问酒馆支不支持 */
export function canPickSwipe(id: number): boolean {
  if (typeof picker?.canOpenSwipePickerForMessage !== 'function') return false;
  return id === -1 || !!picker.canOpenSwipePickerForMessage(id);
}

/** 能不能直接换：酒馆只让最新一楼换，生成时也不行 */
export const canUseSwipe = (id: number): boolean => !!picker?.canJumpToSwipeForMessage?.(id);

export function openSwipes(id: number): void { swipesOf.value = id; }

export async function useSwipe(id: number, swipeId: number): Promise<void> {
  const now = Number(ctx().chat[id]?.swipe_id ?? 0);
  if (swipeId === now) return;
  const script = await stModule('/script.js');
  await script.swipe(null, swipeId > now ? 'right' : 'left', { source: 'swipe_picker', forceMesId: id, forceSwipeId: swipeId });
}

export async function branchFrom(id: number, swipeId: number): Promise<void> {
  await (await stModule('/scripts/bookmarks.js')).branchChat(id, { swipeId });
}

export async function removeSwipe(id: number, swipeId: number): Promise<boolean> {
  return Number.isInteger(await (await stModule('/script.js')).deleteSwipe(swipeId, id));
}
