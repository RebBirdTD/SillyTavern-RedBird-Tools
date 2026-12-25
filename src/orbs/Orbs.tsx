/** 「悬浮球」面板：列出屏幕上的悬浮球，看得出是谁加的，可以藏起来、放回来、去它的设置、把它停用。 */
import { signal } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import { rxDetail, rxSel, showExtension, showRegexPanel } from '../ext/state';
import { setOn } from '../ext/regex';
import { t } from '../i18n/i18n';
import { confirmText, loaded, toast } from '../st/st';
import { setNodeEnabled } from '../tools/scripts/th';
import { MoreMenu, OverlayHost, type MoreItem } from '../ui/Menu';
import { Sheet } from '../ui/Sheet';
import { openGlobal } from '../ui/views';
import { findOrbs, live, pathOf, type Orb } from './find';
import { allShown, hiddenNow, hide, isHidden, setAllShown, setGlimpse, show } from './hide';
import { faceOf, OrbFace } from './OrbFace';
import { pickOrb } from './pick';
import { readCode, sourceOfOrb, type Code, type Source } from './source';

export const orbsOpen = signal(false);
/** 玩家在屏幕上点出来的：这次打开页面期间一直列着 */
const picked: Element[] = [];

const inCodeOf = (code: Code) => (n: string) => code.some(([, w]) => w.has(n));
/** 名字在不在代码里，要等代码读完才知道 */
const pathLater = async (el: Element) => pathOf(el, inCodeOf(await readCode()));

function kindOf(s: Source): { icon: string; text: string } {
  if (s.kind === 'ext') return { icon: 'fa-puzzle-piece', text: t('扩展@@类型') };
  const where = { global: t('全局'), preset: t('预设'), character: t('角色卡'), card: t('角色卡') }[s.kind === 'script' ? s.group.kind : s.scope];
  return s.kind === 'script' ? { icon: 'fa-scroll', text: `${t('脚本@@类型')} · ${where}` } : { icon: 'fa-asterisk', text: `${t('正则')} · ${where}` };
}

function openSettings(s: Source): void {
  orbsOpen.value = false;
  if (s.kind === 'ext') showExtension(s.key);
  else if (s.kind === 'script') openGlobal('scripts');
  else { showRegexPanel(s.scope); rxSel.value = { scope: s.scope, id: s.id }; rxDetail.value = true; }
}

async function turnOff(s: Source): Promise<void> {
  if (s.kind === 'ext') {
    if (await confirmText(t('停用「{name}」？', { name: s.name }), t('这个扩展的所有功能都会关闭，页面会刷新。可以在扩展面板里重新启用。'), t('停用'))) await loaded.extensions.disableExtension(s.key);
    return;
  }
  if (s.kind === 'script') await setNodeEnabled(s.group, s.id, false);
  else await setOn(s.scope, [s.id], false);
  toast('success', t('已停用「{name}」。如果悬浮球还在，请刷新页面。', { name: s.name }), t('悬浮球'));
}

const offLabel = { ext: t('停用这个扩展'), script: t('停用这个脚本'), regex: t('停用这条正则') };

/** 屏幕上的 + 藏着的 + 点出来的，去掉重复的 */
async function collect(): Promise<Orb[]> {
  const out: Orb[] = hiddenNow();
  const add = (el: Element) => { if (!out.some((o) => o.el === el || o.el.contains(el))) out.push({ el, path: pathOf(el, () => false) }); };
  picked.filter((e) => e.isConnected).forEach(add);
  (await findOrbs()).forEach(add);
  out.forEach((o) => faceOf(o.el));
  return out;
}

/** 代码读完后，算出每个球刷新后还能不能找到 */
const withPaths = (list: Orb[], code: Code | null): Orb[] => (!code ? list : list.map((o) => {
  const el = live(o);
  return o.path || !el ? o : { el, path: pathOf(el, inCodeOf(code)) };
}));

const RING_MS = 1800;

function Panel() {
  const [orbs, setOrbs] = useState<Orb[] | null>(null);
  const [code, setCode] = useState<Code | null>(null);
  const [at, setAt] = useState<Orb | null>(null);
  const [picking, setPicking] = useState(false);
  const read = useRef<Code | null>(null);
  const refresh = async () => { const list = withPaths(await collect(), read.current); setOrbs(list); return list; };

  useEffect(() => {
    void refresh();
    void readCode().catch((): Code => []).then((c) => { read.current = c; setCode(c); setOrbs((list) => list && withPaths(list, c)); });
  }, []);
  useEffect(() => {
    if (!at) return;
    setGlimpse(at);
    const timer = setTimeout(() => setAt(null), RING_MS);
    return () => { clearTimeout(timer); setGlimpse(null); };
  }, [at]);

  const pick = async () => {
    setAt(null); setPicking(true);
    const known = (orbs ?? []).filter((o) => !isHidden(o)).map(live).filter((e): e is Element => !!e);
    let el: Element | null = null;
    try { el = await pickOrb(known); } finally { setPicking(false); }
    if (!el) return;
    if (!picked.includes(el)) picked.push(el);
    const list = await refresh();
    setAt(list.find((o) => o.el === el || o.el.contains(el)) ?? null);
  };
  if (picking) return null;

  const el = at && live(at);
  const box = el?.getBoundingClientRect();
  const gone = orbs?.filter(isHidden).length ?? 0;
  // 球被面板挡着：面板先变透明，让他看得到
  const sheet = box && document.querySelector('.rbt-orbs')?.getBoundingClientRect();
  const under = !!box && !!sheet && box.right > sheet.left && box.left < sheet.right && box.bottom > sheet.top && box.top < sheet.bottom;

  return (
    <>
      <Sheet title={t('悬浮球')} sub={orbs?.length ? t('点眼睛图标隐藏悬浮球，它的功能照常。点一行，查看它的位置。') : undefined} cls={`rbt-orbs ${under ? 'peek' : ''}`} onClose={() => { orbsOpen.value = false; }}>
        {orbs?.length === 0 && <div class="rbt-orb-none">{t('屏幕上没有找到悬浮球')}</div>}
        {!!orbs?.length && (
          <div class="rbt-orb-list" role="list">
            {orbs.map((o, i) => {
              const src = code ? sourceOfOrb(o.el, code) : undefined;
              const off = isHidden(o), name = src?.name || (code ? t('来源未知') : t('正在识别来源')), kind = src && kindOf(src);
              const tip = off ? t('显示「{name}」', { name }) : t('隐藏「{name}」', { name });
              const items: MoreItem[] = src ? [
                { icon: 'fa-gear', text: t('打开它的设置'), next: true, onClick: () => openSettings(src) },
                { icon: 'fa-power-off', text: offLabel[src.kind], next: src.kind === 'ext', danger: true, onClick: () => { void turnOff(src).then(() => setTimeout(() => { void refresh(); }, 800)); } },
              ] : [];
              return (
                <div key={i} role="listitem" class={`rbt-orb-row ${off ? 'off' : ''} ${at?.el === o.el ? 'at' : ''}`}>
                  <button type="button" class="rbt-orb-main" title={t('查看它的位置')} onClick={() => setAt({ ...o })}>
                    <OrbFace el={o.el} />
                    <span class="rbt-orb-t">
                      <b>{name}</b>
                      {kind && <small><i class={`fa-solid ${kind.icon}`} aria-hidden="true" /> {kind.text}</small>}
                      {off && code && !o.path && <small>{t('刷新后会重新出现')}</small>}
                    </span>
                  </button>
                  <button type="button" class="rbt-we-eye" title={tip} aria-label={tip} onClick={() => { if (off) show(o); else hide(o, pathLater(o.el)); }}><i class={`fa-solid ${off ? 'fa-eye-slash' : 'fa-eye'}`} aria-hidden="true" /></button>
                  {items.length ? <MoreMenu title={name} items={items} /> : <span class="rbt-orb-nomore" />}
                </div>
              );
            })}
          </div>
        )}
        {gone > 0 && <button type="button" class="rbt-btn rbt-orb-all" onClick={() => { setAllShown(true); orbsOpen.value = false; }}>{t('暂时显示隐藏的 {n} 个', { n: gone })}</button>}
        {orbs && <button type="button" class="rbt-linkbtn rbt-orb-pick" onClick={() => { void pick(); }}><i class="fa-solid fa-hand-pointer" aria-hidden="true" /> {orbs.length ? t('没列出来？在屏幕上点它') : t('在屏幕上点它')}</button>}
      </Sheet>
      {box && <div class="rbt-orb-ring" style={{ left: `${box.left - 5}px`, top: `${box.top - 5}px`, width: `${box.width + 10}px`, height: `${box.height + 10}px`, borderRadius: getComputedStyle(el!).borderRadius === '0px' ? '12px' : `calc(${getComputedStyle(el!).borderTopLeftRadius} + 5px)` }} />}
    </>
  );
}

export function Orbs() {
  if (orbsOpen.value) return <OverlayHost.Provider value={document.documentElement}><Panel /></OverlayHost.Provider>;
  if (!allShown.value) return null;
  return (
    <div class="rbt-orb-stage">
      <div class="rbt-orb-bar" role="status">
        <span>{t('已显示隐藏的 {n} 个悬浮球', { n: hiddenNow().length })}</span>
        <button type="button" class="rbt-btn rbt-btn-small" onClick={() => setAllShown(false)}>{t('重新隐藏')}</button>
      </div>
    </div>
  );
}
