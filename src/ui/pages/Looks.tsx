/**
 * 全局工具箱 › 美化。两块：全局美化（正在用的那套和它能调的）、美化库（所有能选的：红鸟适配美化在最上面，其他美化在下面）。
 */
import type { ComponentChildren } from 'preact';
import { signal } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import { cssMask, MASK_COLORS, type MaskMode } from '../../core/bgMask';
import { isCustomColor, ON_IMAGE_TEXT, QUOTE_COLORS, quoteColor, type LookKind } from '../../core/quote';
import { t } from '../../i18n/i18n';
import { bgImage, bgMaskNow, cssImage } from '../../look/bgShade';
import { chatFont, fontCss, previewFont } from '../../look/fonts';
import { currentChatBg, globalBg, loadGlobalBg } from '../../look/chatBg';
import { accentColor, ACCENTS, accentId, currentMask, currentStTheme, loadThemes, LOOKS, lookId, lookOn, lookShown, quoteGlow, quoteId, READ_CHARS, READ_WIDTHS, readChars, readWidth, setAccent, setBgMask, setQuoteGlow, setQuoteColor, setReadChars, setReadWidth, setStAvatarStyle, setStChatWidth, setStFontScale, stAvatarStyle, stChatWidth, stFontScale, stThemes, themesLoading, useBuiltInLook, useStTheme, type StTheme } from '../../look/look';
import { openDrawer, openDrawerAt } from '../../shell/drawers';
import { mesLayoutOn, setMesLayout } from '../../shell/mesActions';
import { compact, shellOn } from '../../shell/Shell';
import { currentCharacter } from '../../st/st';
import { allCharacters, thumbnailUrl } from '../../tools/cards/cards';
import { Toggle } from '../common';
import { FoldHead } from '../Fold';
import { LOOK_COPY, LOOK_NAME } from '../copy';
import { Ruler } from '../Ruler';
import { ThemeCover } from '../ThemeCover';
import { filesOf } from '../../core/lookThumb';
import { sourceFor } from '../../tools/sources';
import { Section } from './parts';
import { Popup, type Opt } from './setupParts';
import { GLOBAL_TAB_LABELS, openDetail, openGlobal } from '../views';
import { openChatBg } from './CardPage';

/**
 * 美化的缩略图：上传过预览图的用截图，没有的按它的设置自动画一张（见 ThemeCover）。
 * 竖的截图（手机）只露中间一块：整张缩到这么小，字会糊成一片。读不到图时换成自动画的。
 */
export function ThemeArt({ name, th, size }: { name: string; th?: StTheme; size: 'row' | 'sm' }) {
  const src = sourceFor('theme', name).preview;
  // 读不到的那一张：先从小图退到原图，再退到自动画的
  const [bad, setBad] = useState<string[]>([]);
  const pic = filesOf(src).reverse().find((x) => !bad.includes(x));
  if (pic) {
    return (
      <span class={`rbt-lookcard-art rbt-look-shot ${size}`} aria-hidden="true">
        <img key={pic} src={pic} alt="" loading="lazy" decoding="async" onError={() => setBad([...bad, pic])}
          onLoad={(e) => { const el = e.currentTarget as HTMLImageElement; el.classList.toggle('tall', el.naturalHeight > el.naturalWidth * 1.3); }} />
      </span>
    );
  }
  return <span class={`rbt-lookcard-art auto ${size}`} aria-hidden="true"><ThemeCover th={th} /></span>;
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
  const options: Opt[] = list.map((th) => ({ key: th.name, title: th.name, group: t('其他美化'), art: <ThemeArt name={th.name} th={th} size="row" />, selected: !look && cur === th.name, onPick: () => { setOpen(false); void useStTheme(th.name); } }));
  return (
    <Popup title={t('美化')} placeholder={t('搜索美化')} open={open} onClose={() => setOpen(false)} options={options} groupLines cls="rbt-lookpick"
      top={<div class="rbt-lookpick-top"><div class="rbt-look-grp">{LOOK_NAME}<Recommend /></div><LookCards onPick={() => setOpen(false)} /></div>}>
      <button type="button" class={`rbt-pick-box rbt-lookpick-box ${open ? 'open' : ''}`} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>
        {look ? <LookArt l={look} small /> : cur && <ThemeArt key={cur} name={cur} th={theme} size="sm" />}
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

/** 自己选颜色：点开系统的取色窗口，边选边变。value 是选过的颜色，shown 是调到看得清以后实际用的 */
function AnyDot({ value, shown = value, on, onPick }: { value: string; shown?: string; on: boolean; onPick: (c: string) => void }) {
  return (
    <label class={`rbt-accent-dot rbt-dot-any ${on ? 'on' : ''}`} title={t('自定义颜色')} style={on ? { '--c': shown } : undefined}>
      <input type="color" value={value} aria-label={t('自定义颜色')} onInput={(e) => onPick((e.currentTarget as HTMLInputElement).value)} />
    </label>
  );
}

const cssUrl = (u: string) => `url("${u.replace(/["\\\n]/g, encodeURIComponent)}")`;

/** 手机沉浸阅读开着：头像 32px 宽、在名字旁边，正文占满 */
const immersive = () => compact.value && shellOn.value && mesLayoutOn.value;

/** 预览：现在的底色或背景图加遮罩，一条带头像的角色消息，排法和聊天里一样 */
export function Preview({ look, avatar }: { look: Look; avatar: string }) {
  const who = currentCharacter() ?? allCharacters()[0];
  // 聊天单独用着别的美化时，预览也要跟着这里的设置变：发光和字体写在预览自己身上，不看聊天现在的样子
  useEffect(previewFont, []);
  const font = chatFont.value;
  const m = bgMaskNow.value;
  const kind: LookKind = m ? (m.light ? 'dark' : 'light') : (look.id as LookKind);
  const text = m ? (m.light ? ON_IMAGE_TEXT : '#1d1d1f') : look.preview.text;
  const fontFamily = font ? `${fontCss(font)}, var(--rbd-font)` : undefined;
  const style = m
    ? { backgroundImage: `linear-gradient(${cssMask(m)}, ${cssMask(m)}), ${cssUrl(bgImage.value)}`, color: text, fontFamily }
    : { backgroundColor: look.preview.canvas, color: text, fontFamily };
  return (
    <div class={`rbt-look-pv av${avatar} ${immersive() ? 'flow' : ''} glow-${quoteGlow.value}`} style={style} aria-hidden="true">
      <img src={who ? thumbnailUrl(who.avatar) : '/img/ai4.png'} alt="" />
      <div>
        <b>{who?.name ?? t('角色')}</b>
        <span>{t('窗推开一条缝，风里有桂花的味道。')}<span class={kind === 'dark' ? 'rbt-glow' : ''} style={{ color: quoteColor(quoteId.value, kind, !!m) ?? 'inherit' }}>{t('“那就等雨停了再走。”')}</span></span>
      </div>
    </div>
  );
}

const MASK_NAMES = [t('黑'), t('白'), t('米白')];

/**
 * 全局背景图：点开酒馆的「背景」面板。聊天单独设了背景图时，在那个面板里换到的是聊天的图，所以改去聊天工具箱
 * （群聊在聊天工具箱里没有档案，还是去背景面板）。
 */
function BackgroundRow() {
  useEffect(() => { void loadGlobalBg(); }, []);
  const css = globalBg();
  const img = cssImage(css ?? '');
  const own = currentChatBg().locked && !!currentCharacter();
  // 图的名字：酒馆背景的地址最后一段就是文件名
  let name = '';
  try { name = decodeURIComponent(img.split(/[?#]/)[0].split('/').pop() ?? '').replace(/\.[a-z0-9]+$/i, ''); } catch { /* 名字读不出来就不写 */ }
  return (
    <LookRow k={t('全局背景图')}>
      <button type="button" class="rbt-look-bg" title={name} onClick={() => (own ? openChatBg() : openDrawer('backgrounds'))}>
        <span class="im" style={img ? { backgroundImage: cssUrl(img) } : undefined} aria-hidden="true">{!img && <i class="fa-regular fa-image" />}</span>
        <span class="tx"><span>{img || css === null ? name || t('背景图') : t('未设置')}</span><small class={own ? 'wrap' : ''}>{own ? t('这个聊天单独设了背景图，在聊天工具箱里换') : t('和酒馆「背景」面板是同一张')}</small></span>
        <i class="fa-solid fa-chevron-right" aria-hidden="true" />
      </button>
    </LookRow>
  );
}

/**
 * 背景图遮罩：盖在图上的颜色和浓度。所有背景图共用，现在没显示图也能调：图可能只设在某个聊天里，在首页看不到。
 */
function MaskRow() {
  const maskRow = useRef<HTMLDivElement>(null);
  useEffect(() => { if (toMask) { toMask = false; maskRow.current?.scrollIntoView({ block: 'center' }); } });
  void bgMaskNow.value; // 图的亮度是读完图才算出来的：算好以后再画一次，「自己调」从真的深浅开始
  const m = currentMask();
  const custom = !(MASK_COLORS as readonly string[]).includes(m.color);
  // 从自动、原图第一次切过来时，从现在盖的深浅开始调
  const pick = (mode: MaskMode) => setBgMask({ ...m, mode });
  return (
    <LookRow k={t('背景图遮罩')}>
      <div class="rbt-look-mask" ref={maskRow}>
        <Seg<MaskMode> label={t('背景图遮罩')} value={m.mode} onChange={pick} options={[{ id: 'auto', label: t('自动') }, { id: 'none', label: t('原图') }, { id: 'custom', label: t('自己调') }]} />
        {m.mode === 'custom' && <>
          <div class="rbt-look-dots">
            {MASK_COLORS.map((c, i) => <Dot key={c} c={c} label={MASK_NAMES[i]} on={m.color === c} onClick={() => setBgMask({ ...m, color: c })} />)}
            <AnyDot value={m.color} on={custom} onPick={(color) => setBgMask({ ...m, color })} />
          </div>
          <Ruler label={t('浓度')} value={m.alpha} min={0} max={100} unit="%" onChange={(v) => setBgMask({ ...m, alpha: Math.min(100, Math.max(0, Math.round(v))) })} />
        </>}
        {!bgImage.value && <small class="rbt-look-note">{t('显示背景图时生效，聊天里单独设的背景图也算')}</small>}
      </div>
    </LookRow>
  );
}

const GLOWS = [{ id: 'off', label: t('关闭@@发光') }, { id: 'soft', label: t('柔和') }, { id: 'strong', label: t('明显') }] as const;

/** 聊天字体：点开字体那一页 */
function FontFaceRow() {
  const f = chatFont.value;
  return (
    <LookRow k={t('聊天字体')}>
      <button type="button" class="rbt-look-bg" onClick={() => openDetail({ kind: 'fonts' }, GLOBAL_TAB_LABELS.looks)}>
        <span class="im aa" style={f ? { fontFamily: `${fontCss(f)}, var(--rbd-font)` } : undefined} aria-hidden="true">{t('文@@字体')}</span>
        <span class="tx"><span>{f?.name ?? t('系统默认')}</span><small>{!f ? t('可以上传字体，或用谷歌字体') : f.kind === 'file' ? t('上传的文件') : t('谷歌字体')}</small></span>
        <i class="fa-solid fa-chevron-right" aria-hidden="true" />
      </button>
    </LookRow>
  );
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

/** 字号：就是酒馆「设置 › UI 主题 › 字体比例」，两边改哪个都一样 */
function FontScaleRow() {
  const [v, setV] = useState(stFontScale());
  return (
    <LookRow k={t('字号')}>
      <Ruler label={t('字号')} value={v} min={50} max={150} unit="%" onChange={(n) => { const x = Math.min(150, Math.max(50, Math.round(n))); setV(x); setStFontScale(x); }} />
    </LookRow>
  );
}

/** 头像形状：就是酒馆「设置 › UI 主题 › 头像样式」 */
const AVATARS = [{ id: '0', label: t('圆形') }, { id: '1', label: t('长方形') }, { id: '2', label: t('方形') }, { id: '3', label: t('圆角') }];
function AvatarRow({ value, onChange }: { value: string; onChange: () => void }) {
  return <LookRow k={t('头像形状')}><Seg label={t('头像形状')} value={value} options={AVATARS} onChange={(id) => { setStAvatarStyle(id); onChange(); }} /></LookRow>;
}

/** 「自定义」开着没有。没点过时：手机上收着，不把美化库推到下面；电脑上美化库在旁边，直接打开。去选背景图再回来还是原样 */
const customOpen = signal<boolean | null>(null);
/** 从聊天工具箱来调遮罩：打开「自定义」，滚到遮罩那一行 */
let toMask = false;
export function openMask(): void { customOpen.value = true; toMask = true; openGlobal('looks'); }

export function GlobalLook({ list }: { list: StTheme[] }) {
  const look = lookOn.value ? LOOKS.find((l) => l.id === lookId.value) ?? LOOKS[0] : null;
  const kind = (look?.id ?? 'dark') as LookKind;
  const open = customOpen.value ?? !compact.value;
  const [, redraw] = useState(0);
  const avatar = stAvatarStyle();
  // 酒馆的主题自己带着字号：换了美化，重新读一次
  const theme = look ? look.id : currentStTheme();
  return (
    <Section title={t('全局美化')} hint={t('默认应用于所有角色卡，单独绑定的美化优先。')}>
      <div class={`rbt-look-set ${compact.value && open ? 'pin' : ''}`}>
        <LookPicker list={list} />
        {look && <Preview look={look} avatar={avatar} />}
        <FoldHead class="rbt-look-fold" title={t('自定义')} value={open ? undefined : look ? t('颜色、背景图、字体、头像') : t('字号、头像')} tone="dim" open={open} onToggle={() => { customOpen.value = !open; }} />
        {open && <>
          {look ? <>
            <LookRow k={t('界面强调色')}>
              <div class="rbt-look-dots">{ACCENTS.map((a) => <Dot key={a.id} c={a.color} label={a.label} on={accentId.value === a.id} onClick={() => setAccent(a.id)} />)}
                <AnyDot value={isCustomColor(accentId.value) ? accentId.value : accentColor()} shown={accentColor()} on={isCustomColor(accentId.value)} onPick={setAccent} /></div>
            </LookRow>
            <LookRow k={t('对白颜色')}>
              <div class="rbt-look-dots">
                <button type="button" class={`rbt-accent-dot rbt-quote-none ${quoteId.value ? '' : 'on'}`} title={t('不上色')} aria-label={t('不上色')} aria-pressed={!quoteId.value} onClick={() => setQuoteColor(null)} />
                {QUOTE_COLORS.map((q) => <Dot key={q.id} c={q[kind]} label={q.label} on={quoteId.value === q.id} onClick={() => setQuoteColor(q.id)} />)}
                <AnyDot value={isCustomColor(quoteId.value) ? quoteId.value! : quoteColor(quoteId.value, kind) ?? look.preview.text} shown={quoteColor(quoteId.value, kind) ?? undefined} on={isCustomColor(quoteId.value)} onPick={setQuoteColor} />
              </div>
            </LookRow>
            {/* 浅色底上发光像字糊了，不提供；背景图遮好以后是深的就有 */}
            {(bgMaskNow.value ? bgMaskNow.value.light : kind === 'dark') && <LookRow k={t('对白发光')}>
              <Seg label={t('对白发光')} value={quoteGlow.value} options={[...GLOWS]} onChange={setQuoteGlow} />
            </LookRow>}
            <BackgroundRow />
            <MaskRow />
            {/* 手机屏幕本来就窄，正文总是铺满，这一项只在电脑上有用 */}
            {!compact.value && <LookRow k={t('阅读宽度')}>
              <div class="rbt-look-mask">
                <Seg label={t('阅读宽度')} value={readWidth.value} onChange={setReadWidth} options={READ_WIDTHS.map((w) => ({ id: w.id, label: WIDTH_NAMES[w.id] }))} />
                {readWidth.value === 'custom' && <Ruler label={t('一行约多少字')} value={readChars.value} min={READ_CHARS.min} max={READ_CHARS.max} unit={t('字')} onChange={setReadChars} />}
              </div>
            </LookRow>}
          </> : <>
            {/* 全局用别的美化，现在这张卡单独用红鸟适配美化：遮罩在起作用，也要能调 */}
            {lookShown() && <MaskRow />}
            {shellOn.value && !compact.value && <ChatWidthRow />}
          </>}
          {look && <FontFaceRow />}
          <FontScaleRow key={`f:${theme}`} />
          <AvatarRow value={avatar} onChange={() => redraw((n) => n + 1)} />
          {/* 只在用红鸟适配美化时生效：用别的美化时不摆出来 */}
          {shellOn.value && (look || lookShown()) && (
            <label class="rbt-look-toggle">
              <span>{LOOK_COPY.mesLayoutLabel}<small>{t('头像移到名字旁边，正文铺满屏幕')}</small></span>
              <Toggle checked={mesLayoutOn.value} onChange={setMesLayout} title={LOOK_COPY.mesLayoutLabel} />
            </label>
          )}
          <button type="button" class="rbt-look-toggle rbt-look-more" onClick={() => openDrawerAt('settings', '#UI-presets-block')}>
            <span>{t('聊天样式、自定义 CSS')}<small>{t('在酒馆「设置 › UI 主题」里')}</small></span>
            <i class="fa-solid fa-chevron-right" aria-hidden="true" />
          </button>
        </>}
      </div>
    </Section>
  );
}

/** 美化库最上面：红鸟适配美化，淡强调色底 */
export function RedbirdLooks() {
  return (
    <div class="rbt-look-promo">
      <div class="rbt-look-grp">{LOOK_NAME}<Recommend /></div>
      <small>{t('专为三栏界面和手机适配，布局不错位，滚动更流畅')}</small>
      <LookCards />
    </div>
  );
}
