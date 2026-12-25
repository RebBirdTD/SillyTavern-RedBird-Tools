/** 「悬浮球收纳」面板：列出屏幕上的悬浮球，看得出是谁加的，可以藏起来、放回来、去它的设置、把它停用。 */
import { signal } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import { rxDetail, rxSel, showExtension, showRegexPanel } from '../ext/state';
import { scriptsOf, setOn } from '../ext/regex';
import { setCardUse } from '../tools/env/setup';
import { t } from '../i18n/i18n';
import { confirmText, currentCharacter, loaded, toast } from '../st/st';
import { setNodeEnabled } from '../tools/scripts/th';
import { Toggle } from '../ui/common';
import { MoreMenu, OverlayHost, type MoreItem } from '../ui/Menu';
import { Sheet } from '../ui/Sheet';
import { openGlobal } from '../ui/views';
import { findOrbs, live, nativeIds, pathOf, type Orb } from './find';
import { allShown, hiddenNow, hide, isHidden, setAllShown, setGlimpse, show } from './hide';
import { faceOf, OrbFace } from './OrbFace';
import { pickOrb } from './pick';
import { inQr, setInQr } from './qr';
import { labelsOf, readCode, sourceOfOrb, type Code, type Source } from './source';

export const orbsOpen = signal(false);
/** 玩家在屏幕上点出来的：这次打开页面期间一直列着 */
const picked: Element[] = [];

const inCodeOf = (code: Code) => (n: string) => code.some(([, w]) => w.has(n));
/** 名字在不在代码里，要等代码读完才知道 */
const pathLater = async (el: Element) => pathOf(el, inCodeOf(await readCode([labelsOf(el)])));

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
  else {
    await setOn(s.scope, [s.id], false);
    // 这张卡单独开着这条全局正则：全局关了它还在用，把这张卡的也关掉
    const c = currentCharacter();
    if (s.scope === 'global' && c && scriptsOf('global').some((x) => String(x.id) === s.id && !x.disabled)) await setCardUse(String(c.avatar), String(c.name ?? ''), `r:${s.id}`, false);
  }
  toast('success', t('已停用「{name}」。如果悬浮球还在，请刷新页面。', { name: s.name }), t('悬浮球收纳'));
}

const offLabel = { ext: t('停用这个扩展'), script: t('停用这个脚本'), regex: t('停用这条正则') };

/** 屏幕上的 + 藏着的 + 点出来的，去掉重复的 */
async function collect(): Promise<Orb[]> {
  const found = await findOrbs();
  const out: Orb[] = hiddenNow();
  const add = (el: Element) => { if (!out.some((o) => o.el === el || o.el.contains(el))) out.push({ el, path: pathOf(el, () => false) }); };
  picked.filter((e) => e.isConnected).forEach(add);
  found.forEach(add);
  out.forEach((o) => faceOf(o.el));
  return out;
}

/** 代码读完后，算出每个球刷新后还能不能找到 */
const withPaths = (list: Orb[], code: Code): Orb[] => list.map((o) => {
  const el = live(o);
  return o.path || !el ? o : { el, path: pathOf(el, inCodeOf(code)) };
});

const RING_MS = 1800;
/** iPhone 上有人听 touchstart，按下时的样式才会出现 */
const noop = () => {};

/** 这么久还没找到就说一声；请求不停，晚一点回来照样列出来 */
const SLOW_MS = 8000;

function Panel() {
  const [orbs, setOrbs] = useState<Orb[] | null>(null);
  const [failed, setFailed] = useState(false);
  /** 认完了的球 → 来源，认不出是 undefined */
  const [from, setFrom] = useState(new Map<Element, Source | undefined>());
  const [at, setAt] = useState<Orb | null>(null);
  const [picking, setPicking] = useState(false);
  const run = useRef(0);
  /** 列表先画出来，再去代码里认来源 */
  const identify = (list: Orb[]) => {
    const labels = list.map((o) => labelsOf(o.el));
    setTimeout(() => {
      void readCode(labels).catch((): Code => []).then((code) => {
        if (run.current < 0) return;
        const src = list.map((o, i): [Orb, Source | undefined] => [o, sourceOfOrb(labels[i], code)]);
        setFrom((old) => new Map([...old, ...src.flatMap(([o, s]): [Element, Source | undefined][] => [[o.el, s], [live(o) ?? o.el, s]])]));
        setOrbs((now) => now && withPaths(now, code));
      });
    }, 50);
  };
  /** 找一遍。again：重试 */
  const refresh = async (again = false): Promise<Orb[]> => {
    const mine = ++run.current;
    setFailed(false);
    const slow = setTimeout(() => { if (mine === run.current) setFailed(true); }, SLOW_MS);
    try {
      if (again) await nativeIds(true);
      const list = await collect();
      if (mine === run.current) { setOrbs(list); setFailed(false); identify(list); }
      return list;
    } catch (e) {
      console.warn('[RedBird] 没能找到悬浮球', e);
      if (mine === run.current) setFailed(true);
      return [];
    } finally { clearTimeout(slow); }
  };

  useEffect(() => { void refresh(); return () => { run.current = -1; }; }, []);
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
    // 列表还没出来时先不知道球在哪：找到了再告诉它，提示好让开
    try { el = await pickOrb(known); } finally { setPicking(false); }
    if (!el) return;
    if (!picked.includes(el)) picked.push(el);
    const list = await refresh();
    setAt(list.find((o) => o.el === el || o.el.contains(el)) ?? null);
  };
  if (picking) return null;

  const el = at && live(at);
  const box = el?.getBoundingClientRect();
  // 藏着的不用等名单，一打开就数得出来：上面那个按钮从一开始就占好位置
  const gone = (orbs ?? hiddenNow()).filter(isHidden).length;
  const wait = !orbs && !failed;
  // 球被面板挡着：面板先变透明，让他看得到
  const sheet = box && document.querySelector('.rbt-orbs')?.getBoundingClientRect();
  const under = !!box && !!sheet && box.right > sheet.left && box.left < sheet.right && box.bottom > sheet.top && box.top < sheet.bottom;

  return (
    <>
      <Sheet title={t('悬浮球收纳')} sub={t('点眼睛图标隐藏悬浮球，它的功能照常。点一行，查看它的位置。')} cls={`rbt-orbs ${under ? 'peek' : ''}`} onClose={() => { orbsOpen.value = false; }}
        foot={<>
          <div class="rbt-switch-row">
            <div class="rbt-switch-text"><span>{t('加到快速回复栏')}</span><small>{t('在输入框上方显示「悬浮球收纳」按钮')}</small></div>
            <Toggle checked={inQr.value} onChange={setInQr} label={t('加到快速回复栏')} />
          </div>
          <button type="button" class="rbt-btn rbt-orb-pick" onClick={() => { void pick(); }}><i class="fa-solid fa-hand-pointer" aria-hidden="true" /> {orbs && !orbs.length ? t('在屏幕上点它') : t('没列出来？在屏幕上点它')}</button>
        </>}>
        {gone > 0 && <button type="button" class="rbt-btn rbt-orb-all" onClick={() => { setAllShown(true); orbsOpen.value = false; }}>{t('暂时显示隐藏的 {n} 个', { n: gone })}</button>}
        {wait && <div class="rbt-orb-none" role="status"><span class="rbt-spin" aria-hidden="true" />{t('正在找屏幕上的悬浮球…')}</div>}
        {!orbs && failed && <div class="rbt-orb-none" role="alert">{t('没能找到悬浮球')}<button type="button" class="rbt-btn" onClick={() => { void refresh(true); }}>{t('重试')}</button></div>}
        {orbs?.length === 0 && <div class="rbt-orb-none">{t('屏幕上没有找到悬浮球')}</div>}
        {!!orbs?.length && (
          <div class="rbt-orb-list" role="list" onTouchStart={noop}>
            {orbs.map((o, i) => {
              const src = from.get(o.el), code = from.has(o.el);
              const off = isHidden(o), name = src?.name || (code ? t('来源未知') : t('悬浮球')), kind = src && kindOf(src);
              const tip = off ? t('显示「{name}」', { name }) : t('隐藏「{name}」', { name });
              const items: MoreItem[] = src ? [
                { icon: 'fa-gear', text: src.kind === 'script' ? t('打开脚本列表') : t('打开它的设置'), next: true, onClick: () => openSettings(src) },
                { icon: 'fa-power-off', text: offLabel[src.kind], next: src.kind === 'ext', danger: true, onClick: () => { void turnOff(src).then(() => setTimeout(() => { void refresh(); }, 800)); } },
              ] : [];
              return (
                <div key={i} role="listitem" class={`rbt-orb-row ${off ? 'off' : ''} ${at?.el === o.el ? 'at' : ''}`}>
                  <button type="button" class="rbt-orb-main" title={t('查看它的位置')} onClick={() => setAt({ ...o })}>
                    <OrbFace el={o.el} />
                    <span class="rbt-orb-t">
                      {code ? <b>{name}</b> : <span class="rbt-orb-wait"><span class="rbt-spin" aria-hidden="true" />{t('正在识别来源')}</span>}
                      {kind && <small><i class={`fa-solid ${kind.icon}`} aria-hidden="true" /> {kind.text}</small>}
                      {off && code && !o.path && <small>{t('刷新后会重新出现')}</small>}
                    </span>
                  </button>
                  <button type="button" class="rbt-we-eye" title={tip} aria-label={tip} onClick={() => { if (off) show(o); else hide(o, () => pathLater(o.el)); }}><i class={`fa-solid ${off ? 'fa-eye-slash' : 'fa-eye'}`} aria-hidden="true" /></button>
                  {items.length ? <MoreMenu title={name} items={items} /> : <span class="rbt-orb-nomore" />}
                </div>
              );
            })}
          </div>
        )}
      </Sheet>
      {box && <div class="rbt-orb-ring" style={{ left: `${box.left - 5}px`, top: `${box.top - 5}px`, width: `${box.width + 10}px`, height: `${box.height + 10}px`, borderRadius: getComputedStyle(el!).borderRadius === '0px' ? '12px' : `calc(${getComputedStyle(el!).borderTopLeftRadius} + 5px)` }} />}
    </>
  );
}

export function Orbs({ host }: { host: HTMLElement }) {
  if (orbsOpen.value) return <OverlayHost.Provider value={host}><Panel /></OverlayHost.Provider>;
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
