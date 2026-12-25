/** 「Swipe 历史」窗口的数据和操作：换回复、开分支、删回复都用酒馆自己的函数。界面在 Swipes.tsx。 */
import { signal } from '@preact/signals';
import { t } from '../i18n/i18n';
import { ctx, saveSettings, settings, stModule } from '../st/st';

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

/** 用哪个窗口：红鸟版，还是酒馆自己的（和预设、世界书等面板的「原版界面」一样，记住上次选的） */
export const ownSwipes = (): boolean => (settings() as { swipeWindow?: string }).swipeWindow !== 'st';
export function setSwipeWindow(id: number, mode: 'red' | 'st'): void {
  (settings() as { swipeWindow?: string }).swipeWindow = mode;
  saveSettings();
  swipesOf.value = null;
  openSwipes(id);
}

export function openSwipes(id: number): void {
  if (ownSwipes()) { swipesOf.value = id; return; }
  document.querySelector<HTMLElement>(`#chat .mes[mesid="${id}"] .mes_swipe_picker`)?.click();
}

/** 三栏界面里打开了酒馆自己的窗口：标题旁边放一个换回红鸟版的按钮 */
export function addRedSwitch(dlg: Element): void {
  const head = dlg.querySelector('.swipe_picker_header');
  const id = Number(/^swipe_picker_id_(\d+)$/.exec(dlg.querySelector('input[id^="swipe_picker_id_"]')?.id ?? '')?.[1] ?? NaN);
  if (!head || Number.isNaN(id) || head.querySelector('.rbt-wi-modebtn')) return;
  const slot = document.createElement('span');
  slot.className = 'rbt-scope rbt-swp-red';
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'rbt-wi-modebtn cta';
  b.title = t('换回红鸟版的 Swipe 历史窗口');
  b.innerHTML = '<i class="fa-solid fa-right-left" aria-hidden="true"></i>';
  b.append(t('红鸟版界面'));
  b.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    dlg.querySelector<HTMLElement>('.popup-button-close')?.click();
    setSwipeWindow(id, 'red');
  });
  slot.append(b);
  head.querySelector('h3')?.after(slot);
}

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
