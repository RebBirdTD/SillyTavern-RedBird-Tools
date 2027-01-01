/**
 * 工具箱的所有视图和"在哪里打开"的唯一规则：
 * - 聊天工具箱（右侧）= 当前这个聊天和这张卡：角色档案、信息流、变量（边玩边看）；
 * - 全局工具箱 = 按酒馆自己的东西分：预设、世界书、正则、插件、美化，加一个备份。
 *   三栏外壳开着时是居中的大 overlay；没有外壳（手机、或关掉了外壳）时是聊天工具箱里的一个标签。
 * - 在全局工具箱里点一张卡 / 一个预设 / 一本世界书：就地打开详情，带「‹ 返回」，不跳到别处。
 */
import { signal } from '@preact/signals';
import { useEffect } from 'preact/hooks';
import { t } from '../i18n/i18n';

export type ViewId = 'flow' | 'vars' | 'card' | 'global';
export type GlobalTab = 'cards' | 'presets' | 'models' | 'personas' | 'worlds' | 'regex' | 'scripts' | 'plugins' | 'looks' | 'backup';

export const VIEW_LABELS: Record<ViewId, string> = {
  card: t('角色档案@@标签'),
  flow: t('花费明细'),
  vars: t('变量'),
  global: t('全局工具箱'),
};

export const GLOBAL_TABS: GlobalTab[] = ['cards', 'models', 'presets', 'personas', 'worlds', 'regex', 'looks', 'plugins', 'scripts', 'backup'];
export const GLOBAL_TAB_LABELS: Record<GlobalTab, string> = {
  cards: t('角色@@标签'),
  presets: t('预设@@标签'),
  models: t('API·模型@@标签'),
  personas: t('人设@@标签'),
  worlds: t('世界书@@标签'),
  regex: t('正则@@标签'),
  scripts: t('脚本@@标签'),
  plugins: t('插件@@标签'),
  looks: t('美化@@标签'),
  backup: t('备份@@标签'),
};
/** 电脑上全局工具箱左边竖排标签的图标（和导入窗口、左栏用的同一套）。 */
export const GLOBAL_TAB_ICONS: Record<GlobalTab, string> = {
  cards: 'fa-address-card',
  presets: 'fa-sliders',
  models: 'fa-plug',
  personas: 'fa-face-smile',
  worlds: 'fa-book-atlas',
  regex: 'fa-code',
  scripts: 'fa-scroll',
  plugins: 'fa-puzzle-piece',
  looks: 'fa-palette',
  backup: 'fa-box-archive',
};

/** Whether the 全局工具箱 overlay is shown (shell mode only). */
export const sheetOpen = signal(false);
export const globalTab = signal<GlobalTab>('cards');
/** True when the three-column shell is active (desktop and switched on). Kept in sync by Shell. */
export const shellActive = signal(false);

type Opener = (view: ViewId) => void;
let openInDock: Opener = () => {};
let beforeSheet: () => void = () => {};

/** Wiring from index.tsx, so this module has no imports and no cycles. */
export function configureViews(opts: { openInDock: Opener; beforeSheet: () => void }): void {
  openInDock = opts.openInDock;
  beforeSheet = opts.beforeSheet;
}

/** Older names still used by /rbt and call sites. */
const LEGACY: Record<string, { view: ViewId; tab?: GlobalTab }> = {
  env: { view: 'card' }, cards: { view: 'card' },
  maintain: { view: 'global', tab: 'backup' },
  bindings: { view: 'global', tab: 'cards' }, table: { view: 'global', tab: 'cards' },
  presets: { view: 'global', tab: 'presets' }, models: { view: 'global', tab: 'models' }, worlds: { view: 'global', tab: 'worlds' },
  regex: { view: 'global', tab: 'regex' }, scripts: { view: 'global', tab: 'scripts' }, plugins: { view: 'global', tab: 'plugins' }, backup: { view: 'global', tab: 'backup' },
  looks: { view: 'global', tab: 'looks' }, themes: { view: 'global', tab: 'looks' },
};

export function resolveView(name: string): { view: ViewId; tab?: GlobalTab } | null {
  if ((Object.keys(VIEW_LABELS) as string[]).includes(name)) return { view: name as ViewId };
  return LEGACY[name] ?? null;
}

export function openGlobal(tab?: GlobalTab): void {
  if (tab) globalTab.value = tab;
  detailStack.value = [];
  if (shellActive.value) {
    beforeSheet(); // one focus at a time: close any open ST panel first
    sheetOpen.value = true;
    return;
  }
  openInDock('global');
}

export function openView(view: ViewId): void {
  if (view === 'global') { openGlobal(); return; }
  // 一个时刻只看一样：要在右侧面板里看的东西，先把全局工具箱收起来，不然会被挡住
  sheetOpen.value = false;
  detailStack.value = [];
  openInDock(view);
}

/**
 * 打开详情时要滚到哪一块（那一块的标题，比如「正则」「预设自带正则」）：那一块自己滚过去、闪一下，然后清掉。
 * 从「正则」「脚本」标签右边那块点进来时用，不然进去还得自己找。
 */
export const focusSection = signal<string | null>(null);

export function closeSheet(): void {
  focusSection.value = null;
  sheetOpen.value = false;
  detailStack.value = [];
}

export function setGlobalTab(tab: GlobalTab): void {
  globalTab.value = tab;
  detailStack.value = [];
}

// ------------------------------------------------------------ detail ---

export type Detail = { kind: 'card'; avatar: string } | { kind: 'preset'; name: string } | { kind: 'world'; name: string } | { kind: 'theme'; name: string } | { kind: 'fonts' }
  | { kind: 'persona'; id: string } | { kind: 'persona-new'; forCard?: string; forChat?: string; chatKey?: string };
interface DetailEntry { d: Detail; back: string; /** 从哪张列表点进来的：列表当时的位置，返回时交还给它 */ list?: unknown; /** 点进来之前滚到哪，返回时回到那里 */ top: number }

/** 全局工具箱里滚动的那一块（三栏界面的大窗口，或者侧边面板） */
export const globalScroller = (): HTMLElement | null =>
  document.querySelector<HTMLElement>('.rbt-sheet-main > .rbt-sheet-body') ?? document.querySelector('.rbt-dock-global')?.closest<HTMLElement>('.rbt-body') ?? null;

/** A stack, so card → preset → card can go back step by step. Cleared when switching tabs. */
export const detailStack = signal<DetailEntry[]>([]);
export function currentDetail(): DetailEntry | null {
  const st = detailStack.value;
  return st[st.length - 1] ?? null;
}


/** `back` names where 「‹」 returns to, e.g. the tab name or the previous detail title. */
export function openDetail(d: Detail, back: string, focus?: string, list?: unknown): void {
  focusSection.value = focus ?? null;
  detailStack.value = [...detailStack.value, { d, back, list, top: globalScroller()?.scrollTop ?? 0 }];
}

/** 现在的详情换成另一个（换了预设、改了名），返回还是回原处 */
export function replaceDetail(d: Detail, back: string): void {
  detailStack.value = [...detailStack.value.slice(0, -1), { ...detailStack.value[detailStack.value.length - 1], d, back }];
}

/**
 * 一块的标题是要滚到的那一块，而且它在刚打开的详情页里（data-rbt-detail）：滚过去、闪一下；收起的那块先展开（onHit）。
 * 聊天工具箱里同名的「正则」「脚本」不算，免得旁边那栏也跟着跳。
 */
export function useFocusSection(title: string, ref: { current: HTMLElement | null }, onHit?: () => void): void {
  const want = focusSection.value;
  useEffect(() => {
    if (want !== title || !ref.current?.closest('[data-rbt-detail]')) return;
    focusSection.value = null;
    onHit?.();
    // 等展开、排好版再滚
    setTimeout(() => {
      const el = ref.current;
      if (!el) return;
      el.scrollIntoView({ block: 'start', behavior: 'smooth' });
      el.classList.add('rbt-flash');
      setTimeout(() => el.classList.remove('rbt-flash'), 1800);
    }, 120);
  }, [want]);
}

export function goBack(): void {
  focusSection.value = null;
  const list = currentDetail()?.list ?? null;
  detailStack.value = detailStack.value.slice(0, -1);
  returned = list; // 放在换页后面：换页会清掉上一次的
}

let returned: unknown = null;
/** 点「‹」回到列表时，取回当时的位置；只能取一次。不是返回来的就是 null，列表从头开始。 */
export function takeReturned<T>(): T | null {
  const r = returned as T | null;
  returned = null;
  return r;
}

let moves = 0;
/** 换页、开关工具箱都算走动（停靠栏自己的开关和标签在 Panel.tsx 里登记） */
export const countMove = (): void => { moves++; returned = null; };
for (const s of [detailStack, sheetOpen, globalTab] as { subscribe(f: () => void): unknown }[]) s.subscribe(countMove);
/** 要等一会儿的操作开始时记一下，做完再问：用户是不是一直没去别的页面。去了就别再把人拉回来。 */
export function stayMark(): () => boolean {
  const at = moves;
  return () => moves === at;
}
