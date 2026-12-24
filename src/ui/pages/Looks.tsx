/**
 * 全局工具箱 › 美化。两块：全局美化（正在用的那套和它能调的）、美化库（所有能选的：红鸟适配美化在最上面，其他美化在下面）。
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { cssMask, MASK_COLORS, type MaskMode } from '../../core/bgMask';
import { ON_IMAGE_TEXT, QUOTE_COLORS, quoteColor, type LookKind } from '../../core/quote';
import { t } from '../../i18n/i18n';
import { bgImage, bgMaskNow } from '../../look/bgShade';
import { ACCENTS, accentId, currentMask, currentStTheme, loadThemes, LOOKS, lookId, lookOn, quoteId, READ_CHARS, READ_WIDTHS, readChars, readWidth, setAccent, setBgMask, setQuoteColor, setReadChars, setReadWidth, setStChatWidth, stChatWidth, stThemes, themesLoading, useBuiltInLook, useStTheme, type StTheme } from '../../look/look';
import { openDrawer, openDrawerAt } from '../../shell/drawers';
import { mesLayoutOn, setMesLayout } from '../../shell/mesActions';
import { compact, shellOn } from '../../shell/Shell';
import { Toggle } from '../common';
import { LOOK_COPY, LOOK_NAME } from '../copy';
import { Ruler } from '../Ruler';
import { Section } from './parts';
import { Popup, type Opt } from './setupParts';

/** 几个关键颜色的小色块：面板底色、正文、斜体、引号。 */
export function Swatches({ t, big }: { t: StTheme; big?: boolean }) {
  const cols = [t.blur_tint_color, t.main_text_color, t.italics_text_color, t.quote_text_color].filter(Boolean) as string[];
  if (!cols.length) return null;
  return <span class={`rbt-swatches ${big ? 'big' : ''}`} aria-hidden="true">{cols.map((c, i) => <i key={i} style={{ background: c }} />)}</span>;
}

export function useThemes(): void {
  useEffect(() => { if (!stThemes.value.length && !themesLoading.value) void loadThemes(); }, []);
}

type Look = (typeof LOOKS)[number];

/** 小样：底色、面板、两行字、强调色 */
function LookArt({ l, small }: { l: Look; small?: boolean }) {
  const p = l.preview;
  return (
    <span class={`rbt-lookcard-art ${small ? 'sm' : ''}`} style={{ background: p.canvas }} aria-hidden="true">
      <span class="rbt-lookcard-panel" style={{ background: p.panel }}>
        <i style={{ background: p.text }} />
        <i style={{ background: p.sub }} />
        <b style={{ background: 'var(--rbd-accent)' }} />
      </span>
    </span>
  );
}

/** 红鸟适配美化的三套，并排。点一套就换上。 */
function LookCards({ onPick }: { onPick?: () => void }) {
  return (
    <div class="rbt-lookcards" role="group" aria-label={LOOK_NAME}>
      {LOOKS.map((l) => {
        const on = lookOn.value && lookId.value === l.id;
        return (
          <button key={l.id} type="button" class={`rbt-lookcard ${on ? 'on' : ''}`} aria-pressed={on} title={l.desc} onClick={() => { onPick?.(); if (!on) void useBuiltInLook(l.id); }}>
            <LookArt l={l} />
            <span class="rbt-lookcard-name">{l.label}</span>
          </button>
        );
      })}
    </div>
  );
}

const Recommend = () => <span class="rbt-tag tone-accent">{t('推荐')}</span>;

/** 换全局美化的选择框：框里是现在这套的小样和名字；点开上面是红鸟的三套，下面是其他美化 */
function LookPicker({ list }: { list: StTheme[] }) {
  const [open, setOpen] = useState(false);
  const cur = currentStTheme();
  const look = lookOn.value ? LOOKS.find((l) => l.id === lookId.value) ?? LOOKS[0] : null;
  const theme = list.find((x) => x.name === cur);
  const options: Opt[] = list.map((th) => ({ key: th.name, title: th.name, group: t('其他美化'), trail: <Swatches t={th} />, selected: !look && cur === th.name, onPick: () => { setOpen(false); void useStTheme(th.name); } }));
  return (
    <Popup title={t('美化')} placeholder={t('搜索美化')} open={open} onClose={() => setOpen(false)} options={options} groupLines cls="rbt-lookpick"
      top={<div class="rbt-lookpick-top"><div class="rbt-look-grp">{LOOK_NAME}<Recommend /></div><LookCards onPick={() => setOpen(false)} /></div>}>
      <button type="button" class={`rbt-pick-box rbt-lookpick-box ${open ? 'open' : ''}`} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
        {look ? <LookArt l={look} small /> : theme && <Swatches t={theme} />}
        <span class="rbt-pick-v">{look ? look.label : (cur || t('酒馆默认'))}</span>
        <i class={`fa-solid ${open ? 'fa-chevron-up' : 'fa-chevron-down'} rbt-pick-ar`} aria-hidden="true" />
      </button>
    </Popup>
  );
}

/** 一行设置：电脑上名字在左、控件在右；手机上名字在上 */
function LookRow({ k, children }: { k: string; children: ComponentChildren }) {
  return <div class="rbt-look-row"><span class="rbt-look-k">{k}</span><div class="rbt-look-c">{children}</div></div>;
}

function Seg<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <span class="rbt-vseg rbt-look-seg" role="radiogroup" aria-label={label}>
      {options.map((o) => <button key={o.id} type="button" role="radio" aria-checked={value === o.id} class={value === o.id ? 'on' : ''} onClick={() => { if (value !== o.id) onChange(o.id); }}>{o.label}</button>)}
    </span>
  );
}

function Dot({ c, label, on, onClick }: { c: string; label: string; on: boolean; onClick: () => void }) {
  return <button type="button" class={`rbt-accent-dot ${on ? 'on' : ''}`} title={label} aria-label={label} aria-pressed={on} style={{ '--c': c }} onClick={onClick} />;
}

/** 预览：现在的底色或背景图加遮罩，一句玩家的话、一句带对白的正文 */
function Preview({ look }: { look: Look }) {
  const m = bgMaskNow.value;
  const kind: LookKind = m ? (m.light ? 'dark' : 'light') : (look.id as LookKind);
  const text = m ? (m.light ? ON_IMAGE_TEXT : '#1d1d1f') : look.preview.text;
  const style = m
    ? { backgroundImage: `linear-gradient(${cssMask(m)}, ${cssMask(m)}), url("${bgImage.value.replace(/["\\\n]/g, encodeURIComponent)}")`, color: text }
    : { backgroundColor: look.preview.canvas, color: text };
  return (
    <div class="rbt-look-pv" style={style} aria-hidden="true">
      <span class="rbt-look-pv-me">{t('雨还没停，再坐一会儿吧。')}</span>
      <span>{t('她把窗推开一条缝，风里有桂花的味道。')}<span style={{ color: quoteColor(quoteId.value, kind) ?? 'inherit' }}>{t('“那就等雨停了再走。”')}</span></span>
    </div>
  );
}

const MASK_NAMES = [t('黑'), t('白'), t('米白')];

/** 背景图：没有时说没有、给去选的按钮；有时调盖在图上的颜色和浓度 */
function BackgroundRow() {
  void bgMaskNow.value; // 图的亮度是读完图才算出来的：算好以后再画一次，「自己调」从真的深浅开始
  if (!bgImage.value) {
    return (
      <LookRow k={t('背景图')}>
        <span class="rbt-look-nobg">{t('没有设')}</span>
        <button type="button" class="rbt-btn rbt-btn-small rbt-push" onClick={() => openDrawer('backgrounds')}>{t('选背景图')}<i class="fa-solid fa-chevron-right" aria-hidden="true" /></button>
      </LookRow>
    );
  }
  const m = currentMask();
  const custom = !(MASK_COLORS as readonly string[]).includes(m.color);
  // 从自动、原图第一次切过来时，从现在盖的深浅开始调
  const pick = (mode: MaskMode) => setBgMask({ ...m, mode });
  // 图的名字：酒馆背景的地址最后一段就是文件名
  let name = '';
  try { name = decodeURIComponent(bgImage.value.split(/[?#]/)[0].split('/').pop() ?? '').replace(/\.[a-z0-9]+$/i, ''); } catch { /* 名字读不出来就不写 */ }
  return (<>
    <LookRow k={t('背景图')}>
      <span class="rbt-look-bgname" title={name}>{name}</span>
      <button type="button" class="rbt-btn rbt-btn-small rbt-push" onClick={() => openDrawer('backgrounds')}>{t('换背景图')}<i class="fa-solid fa-chevron-right" aria-hidden="true" /></button>
    </LookRow>
    <LookRow k={t('背景图遮罩')}>
      <div class="rbt-look-mask">
        <Seg<MaskMode> label={t('背景图遮罩')} value={m.mode} onChange={pick} options={[{ id: 'auto', label: t('自动') }, { id: 'none', label: t('原图') }, { id: 'custom', label: t('自己调') }]} />
        {m.mode === 'custom' && <>
          <div class="rbt-look-dots">
            {MASK_COLORS.map((c, i) => <Dot key={c} c={c} label={MASK_NAMES[i]} on={m.color === c} onClick={() => setBgMask({ ...m, color: c })} />)}
            {/* 别的颜色：系统的取色窗口，边选边变 */}
            <label class={`rbt-accent-dot rbt-dot-any ${custom ? 'on' : ''}`} title={t('别的颜色')} style={custom ? { '--c': m.color } : undefined}>
              <input type="color" value={m.color} aria-label={t('别的颜色')} onInput={(e) => setBgMask({ ...m, color: (e.currentTarget as HTMLInputElement).value })} />
            </label>
          </div>
          <Ruler label={t('浓度')} value={m.alpha} min={0} max={100} unit="%" onChange={(v) => setBgMask({ ...m, alpha: Math.min(100, Math.max(0, Math.round(v))) })} />
        </>}
      </div>
    </LookRow>
  </>);
}

/** 其他美化的阅读宽度：就是酒馆「用户设置 › 聊天宽度」，两边改哪个都一样。 */
function ChatWidthRow() {
  const [v, setV] = useState(stChatWidth());
  return (
    <LookRow k={t('阅读宽度')}>
      <Ruler label={t('阅读宽度（屏幕宽度的百分比）')} value={v} min={25} max={100} unit="%" onChange={(n) => { const w = Math.min(100, Math.max(25, Math.round(n))); setV(w); setStChatWidth(w); }} />
    </LookRow>
  );
}

const WIDTH_NAMES = { normal: t('适中'), wide: t('宽'), full: t('铺满'), custom: t('自己调') };

export function GlobalLook({ list }: { list: StTheme[] }) {
  const look = lookOn.value ? LOOKS.find((l) => l.id === lookId.value) ?? LOOKS[0] : null;
  const kind = (look?.id ?? 'dark') as LookKind;
  return (
    <Section title={t('全局美化')} hint={t('没设美化的卡都用它')}>
      <div class="rbt-look-set">
        <LookPicker list={list} />
        {look ? <>
          <Preview look={look} />
          <LookRow k={t('强调色')}>
            <div class="rbt-look-dots">{ACCENTS.map((a) => <Dot key={a.id} c={a.color} label={a.label} on={accentId.value === a.id} onClick={() => setAccent(a.id)} />)}</div>
          </LookRow>
          <LookRow k={t('对白颜色')}>
            <div class="rbt-look-dots">
              <button type="button" class={`rbt-accent-dot rbt-quote-none ${quoteId.value ? '' : 'on'}`} title={t('不上色')} aria-label={t('不上色')} aria-pressed={!quoteId.value} onClick={() => setQuoteColor(null)} />
              {QUOTE_COLORS.map((q) => <Dot key={q.id} c={q[kind]} label={q.label} on={quoteId.value === q.id} onClick={() => setQuoteColor(q.id)} />)}
            </div>
          </LookRow>
          <BackgroundRow />
          {/* 手机屏幕本来就窄，正文总是铺满，这一项只在电脑上有用 */}
          {!compact.value && <LookRow k={t('阅读宽度')}>
            <div class="rbt-look-mask">
              <Seg label={t('阅读宽度')} value={readWidth.value} onChange={setReadWidth} options={READ_WIDTHS.map((w) => ({ id: w.id, label: WIDTH_NAMES[w.id] }))} />
              {readWidth.value === 'custom' && <Ruler label={t('一行约多少字')} value={readChars.value} min={READ_CHARS.min} max={READ_CHARS.max} unit={t('字')} onChange={setReadChars} />}
            </div>
          </LookRow>}
        </> : shellOn.value && !compact.value && <ChatWidthRow />}
        {/* 只在用红鸟适配美化时生效：用别的美化时不摆出来 */}
        {shellOn.value && look && (
          <label class="rbt-look-toggle">
            <span>{LOOK_COPY.mesLayoutLabel}<small>{t('头像移到名字旁边，正文铺满屏幕')}</small></span>
            <Toggle checked={mesLayoutOn.value} onChange={setMesLayout} title={LOOK_COPY.mesLayoutLabel} />
          </label>
        )}
        <button type="button" class="rbt-look-toggle rbt-look-more" onClick={() => openDrawerAt('settings', '#UI-presets-block')}>
          <span>{t('更多外观设置')}<small>{t('字号、头像形状、聊天样式、自定义 CSS，在酒馆「设置 › UI 主题」里')}</small></span>
          <i class="fa-solid fa-chevron-right" aria-hidden="true" />
        </button>
      </div>
    </Section>
  );
}

/** 美化库最上面：红鸟适配美化，淡强调色底 */
export function RedbirdLooks() {
  return (
    <div class="rbt-look-promo">
      <div class="rbt-look-grp">{LOOK_NAME}<Recommend /></div>
      <small>{t('专为三栏界面和手机做，不会错位，滚动更流畅')}</small>
      <LookCards />
    </div>
  );
}
