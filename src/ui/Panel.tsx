import { signal } from '@preact/signals';
import { t } from '../i18n/i18n';
import { Grip } from './Grip';
import { TitleBar } from './TitleBar';
import { APP_NAME } from '../core/name';
import { useEffect } from 'preact/hooks';
import { ReportButton } from './Report';
import { FlowView } from './FlowView';
import { CardPage } from './pages/CardPage';
import { DropHint, GlobalTabs, GlobalToolbox, ImportButton, useDropImport } from './pages/GlobalToolbox';
import { VarsView } from './VarsView';
import { countMove, shellActive, VIEW_LABELS, type ViewId } from './views';
import { charsTick } from '../shell/characters';
import { ctx, currentCharacter } from '../st/st';

export type TabId = ViewId;

export const panelOpen = signal(false);
export const activeTab = signal<TabId>('card');
panelOpen.subscribe(countMove);
activeTab.subscribe(countMove);

/** In shell mode the management views open as overlays, so the dock keeps only the watch-while-playing tabs. */
function tabsNow(): TabId[] {
  return shellActive.value ? ['card', 'flow', 'vars'] : ['card', 'flow', 'vars', 'global'];
}

/**
 * The toolbox is a side dock on the right. On wide screens the chat column makes room for it
 * (see .rbt-docked rules in style.css); on narrow screens it covers the chat full-screen.
 */
const WIDTH_KEY = 'rbt-dock-width';
const MIN_W = 320;
const DEFAULT_W = 440;
/** 拖宽两边时，中间的聊天至少留这么宽 */
export const CHAT_MIN = 360;

function maxWidth(): number {
  const vw = window.innerWidth || document.documentElement.clientWidth || 1280;
  return Math.max(MIN_W, Math.floor(vw * 0.5));
}

function clampWidth(w: number): number {
  return Math.round(Math.min(Math.max(MIN_W, w), maxWidth()));
}

function loadWidth(): number {
  const saved = Number(localStorage.getItem(WIDTH_KEY));
  return clampWidth(Number.isFinite(saved) && saved > 0 ? saved : DEFAULT_W);
}

/** 左栏多宽、收没收起由样式算：两边怎么变，中间都给聊天留够 */
function setDockWidth(w: number): void {
  document.body.style.setProperty('--rbt-dock-w', `max(${MIN_W}px, min(${w}px, 100dvw - var(--rbt-L, 0px) - ${CHAT_MIN}px))`);
}

/** RedBird Dark (and themes built like it) lay out the chat with --rbd-left/--rbd-right. */
function detectThemeLayout(): void {
  const themed = getComputedStyle(document.documentElement).getPropertyValue('--rbd-panel-w').trim() !== '';
  document.body.classList.toggle('rbt-theme-layout', themed);
}

export function openPanel(tab?: TabId): void {
  if (tab) activeTab.value = tab;
  panelOpen.value = true;
}

/** 「聊天工具箱 [头像]」：一眼看出这里的东西是这段聊天、这张卡的。只放头像不写名字；群聊和没打开聊天时不放。 */
function ToolboxTitle() {
  void charsTick.value;
  const c = ctx();
  const char = currentCharacter();
  return (
    <>
      {t('聊天工具箱')}
      {char && <img class="rbt-title-who" src={c.getThumbnailUrl('avatar', char.avatar)} alt={char.name} title={char.name} />}
    </>
  );
}

export function Panel() {
  const open = panelOpen.value;
  if (!tabsNow().includes(activeTab.value)) activeTab.value = 'card';

  useEffect(() => {
    document.body.classList.toggle('rbt-docked', open);
    if (!open) return;
    detectThemeLayout();
    setDockWidth(loadWidth());
    const onResize = () => {
      detectThemeLayout();
      setDockWidth(loadWidth());
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [open]);

  if (!open) return null;

  return (
    <aside class="rbt-panel rbt-dock">
      <Grip class="rbt-dock-grip" label={t('聊天工具箱宽度')} edge="left" min={MIN_W} read={(el) => el.parentElement!.getBoundingClientRect().width}
        max={() => Math.min(maxWidth(), window.innerWidth - (document.querySelector<HTMLElement>('.rbt-left')?.offsetWidth ?? 0) - CHAT_MIN)}
        put={(w) => { setDockWidth(w); try { localStorage.setItem(WIDTH_KEY, String(Math.round(w))); } catch { /* 存不了就只管这一次 */ } }}
        reset={() => { try { localStorage.removeItem(WIDTH_KEY); } catch { /* ignore */ } setDockWidth(loadWidth()); }} />
      {/* 第一行：这是哪里（标题）和怎么离开（✕）；第二行：标签 */}
      <TitleBar class="rbt-dock-titlebar" icon={shellActive.value ? 'fa-toolbox' : 'fa-feather-pointed'} title={shellActive.value ? <ToolboxTitle /> : APP_NAME} onClose={() => { panelOpen.value = false; }}>
        <ReportButton />
      </TitleBar>
      <div class="rbt-header-tabs">
        <div class="rbt-tabs" role="tablist">
          {tabsNow().map((id) => (
            <button key={id} role="tab" aria-selected={activeTab.value === id} class={activeTab.value === id ? 'active' : ''} onClick={() => { activeTab.value = id; }}>{id === 'global' ? t('全局') : VIEW_LABELS[id]}</button>
          ))}
        </div>
      </div>
      <div class="rbt-body">
        {activeTab.value === 'flow' && <FlowView />}
        {activeTab.value === 'vars' && <VarsView />}
        {activeTab.value === 'card' && <CardPage />}
        {activeTab.value === 'global' && <DockGlobal />}
      </div>
    </aside>
  );
}

/** 全局工具箱 inside the dock (phones / no shell): sub-tabs + 导入, and drop-to-import. */
function DockGlobal() {
  const drop = useDropImport();
  return (
    <div class="rbt-dock-global" {...drop.handlers}>
      <div class="rbt-dock-subtabs"><GlobalTabs /><ImportButton /></div>
      <GlobalToolbox />
      {drop.dragging !== null && <DropHint count={drop.dragging} />}
    </div>
  );
}
