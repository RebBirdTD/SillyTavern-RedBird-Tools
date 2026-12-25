/**
 * 红鸟版人设面板（三栏界面左栏「人设」）。左边是人设列表（搜索、新建），右边是一个人设的详情：
 * 顶部大头像（背景是同一张图的模糊版），下面资料、「哪些聊天会自动用这个人设」、更多设置、删除。
 * 手机上先是列表，点进一个人设才是详情。数据都写在酒馆自己的地方（见 st/personas.ts），和酒馆原版面板改的是同一份。
 */
import type { RefObject } from 'preact';
import { signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { t } from '../i18n/i18n';
import { chatId, ctx, currentCharacter, loaded, toast, confirmText } from '../st/st';
import { personaLabel,
  createPersona, currentPersona, deletePersonas, linkedPersonas, lockChatPersona, personaCards, personaDesc, personaForChat, personaGroups, personaIds, personaImage,
  personaName, personaPlace, personaThumb, personaTitle, pickAvatar, renamePersona, setPersonaAvatar, setPersonaDesc, setPersonaPlace, setPersonaTitle,
} from '../st/personas';
import { CheckRow, ManageBar, ManageBtn, pickState, useBatch, useTokenCount } from '../ui/common';
import { SideBar, SideFilter, SideTop } from '../ui/SidePanel';
import { isPhone } from '../ui/Menu';
import { Popup, Select, type Opt } from '../ui/pages/setupParts';
import { Sheet } from '../ui/Sheet';
import { bindPersona, boundPersonas, matchText, personaTick, Section, unbindPersona, watchPersonas } from '../ui/pages/parts';
import { setGlobalPersona } from '../ui/pages/GlobalToolbox';
import { compact, isTempChat, shellOn } from '../shell/Shell';
import { openDrawer } from '../shell/drawers';
import { allCharacters, thumbnailUrl } from '../tools/cards/cards';
import { shortSaveName } from '../shell/recent';
import { personaStatus } from '../shell/StatusBar';
import { bookNames } from '../wi/bridge';
import { setPeMode } from './mount';
import { LongField } from '../ui/LongField';

/** 正在看的人设；手机上是不是在详情页 */
const selected = signal('');
const phoneDetail = signal(false);
const scroller = () => document.getElementById('PersonaManagement');
/** 列表画到第几个、滚到哪、搜了什么、筛了什么：看完一个人设回来还在原处 */
type PeFilter = 'all' | 'linked' | 'free';
export interface ListAt { n: number; top: number; q: string; f?: PeFilter }
let listAt: ListAt = { n: 60, top: 0, q: '' };
/** 刚新建的人设：它的名字框一出来就选中，好马上改 */
const nameFocus = signal('');
/** 面板里点过几次人设：新建要等一会儿，等的时候点了别的就不跳过去 */
let picks = 0;
/** 每次打开面板：选中现在用的人设。从聊天里打开时手机上直接进它的详情，在首页打开先看列表。 */
export function resetPersonaView(): void {
  selected.value = chatPersona() || globalId() || currentPersona();
  phoneDetail.value = !!chatPersona();
  listAt = { n: 60, top: 0, q: '' };
  picks++;
  nameFocus.value = '';
}

const pu = () => ctx().powerUserSettings ?? {};
const globalId = (): string => { const d = String(pu().default_persona ?? ''); return d && pu().personas?.[d] !== undefined ? d : ''; };
/** 这段聊天的卡或群组（人设绑定用的 key）和名字；没在聊天里是 null */
function chatTarget(): { key: string; name: string; group: boolean } | null {
  const c = ctx();
  if (!c.getCurrentChatId?.()) return null;
  if (c.groupId) {
    const g = (c.groups ?? []).find((x: { id: string }) => x.id === c.groupId);
    return { key: String(c.groupId), name: String(g?.name ?? ''), group: true };
  }
  const ch = currentCharacter();
  return ch ? { key: String(ch.avatar), name: String(ch.name), group: false } : null;
}
const chatName = (): string => { const c = ctx(); const id = String(c.getCurrentChatId?.() ?? ''); return id ? shortSaveName(id, chatTarget()?.name) : ''; };
/** 有聊天时才有「当前人设」；首页没有 */
const chatPersona = (): string => (ctx().getCurrentChatId?.() || isTempChat() ? currentPersona() : '');
const lockedId = (): string => String(ctx().chatMetadata?.persona ?? '');

/** 删完了：还停在它上面才换到下一个；等的时候已经点开别的，就不动 */
function gone(id: string, next: string): boolean {
  if (selected.value && selected.value !== id) return false;
  selected.value = next;
  return true;
}

const stayPick = () => { const at = picks; return () => picks === at; };

/** 人设面板；全局工具箱 › 人设在电脑上也是它（embedded），改哪边都一样 */
export function PersonaPanel({ embedded, onCard }: { key?: string; embedded?: boolean; onCard?: (avatar: string) => void }) {
  const mainRef = useRef<HTMLDivElement>(null);
  void personaTick.value;
  void compact.value; // 窗口拉过 1000px、平板转屏：两栏和手机排法跟着换
  useEffect(watchPersonas, []);
  const ids = personaIds();
  let id = selected.value;
  if (!id || !ids.includes(id)) id = ids.includes(currentPersona()) ? currentPersona() : ids[0] ?? '';
  const phone = isPhone();
  const select = (x: string) => {
    if (phone && !phoneDetail.value) listAt.top = scroller()?.scrollTop ?? 0;
    selected.value = x; phoneDetail.value = true;
    picks++;
  };
  // 换了人设从头看；手机上回到列表时回到原来的位置
  const showDetail = !phone || phoneDetail.value;
  useLayoutEffect(() => { const s = embedded ? mainRef.current : scroller(); if (s) s.scrollTop = showDetail ? 0 : listAt.top; }, [id, showDetail]);
  if (phone) {
    return phoneDetail.value && id
      ? <div class="rbt-pe phone"><button type="button" class="rbt-pe-back" onClick={() => { phoneDetail.value = false; }}><i class="fa-solid fa-chevron-left" aria-hidden="true" />{t('所有人设')}</button><PersonaEditor key={id} id={id} onOpen={select} onGone={(next) => { if (gone(id, next)) phoneDetail.value = false; }} /></div>
      : <div class="rbt-pe phone"><PersonaList ids={ids} onPick={select} nav keep={listAt} stay={stayPick} /></div>;
  }
  return (
    <div class={`rbt-pe ${embedded ? 'embedded' : ''}`}>
      <div class="rbt-pe-side"><PersonaList ids={ids} cur={id} onPick={select} keep={listAt} stay={stayPick} /></div>
      <div class="rbt-pe-main" ref={mainRef}>{id ? <PersonaEditor key={id} id={id} onCard={onCard} onOpen={select} onGone={(next) => { gone(id, next); }} /> : <div class="rbt-pe-none">{t('还没有人设。点左边「新建」建一个。')}</div>}</div>
    </div>
  );
}

/** 列表最上面：没设专用人设的卡用哪个（酒馆的「默认人设」）。正在聊的卡用自己的人设时，换了也不动现在的 */
function GlobalPick({ ids }: { ids: string[] }) {
  const [busy, setBusy] = useState(false);
  const def = globalId();
  const now = personaStatus();
  const held = !!chatTarget() && now.avatar !== def && (now.source === 'chat' || now.source === 'character' || now.source === 'group');
  const pick = async (id: string) => {
    if (!id || id === def) return;
    setBusy(true);
    try { await setGlobalPersona(id); } finally { setBusy(false); }
  };
  return (
    <Section title={t('全局人设')} hint={t('默认应用于所有角色卡，单独绑定的人设优先。')}>
      <Select title={t('全局人设')} value={def} disabled={busy} placeholder={t('还没设')} onChange={(id) => { void pick(id); }} options={ids.map((id) => ({ value: id, label: personaLabel(id), lead: personaThumb(id) }))} />
      {held && <small class="rbt-muted">{t('「{card}」用自己的「{persona}」。在这里换的全局人设，离开这张卡后生效。', { card: chatTarget()!.name, persona: now.name })}</small>}
    </Section>
  );
}

/**
 * 人设列表：人设面板左边、手机上的人设面板、全局工具箱的人设库都用它。
 * nav = 点了进下一页（行尾有 ›）；不是的话点了在右边显示，选中的那行有底色。
 * keep 记着画到第几个、搜了什么，看完一个人设回来还在原处。
 */
export function PersonaList({ ids, cur = '', onPick, nav, keep, stay }: { ids: string[]; cur?: string; onPick: (id: string) => void; nav?: boolean; keep: ListAt; /** 记下现在在哪，返回的函数回答「是不是还在这」 */ stay: () => () => boolean }) {
  const [q, setQ] = useState(keep.q);
  const [f, setF] = useState<PeFilter>(keep.f ?? 'all');
  const [busy, setBusy] = useState(false);
  const [managing, setManaging] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const now = chatPersona();
  const def = globalId();
  // 当前人设排在最上面，接着是全局人设
  const rank = (x: string) => (x === now ? 0 : x === def ? 1 : 2);
  // 绑了角色卡或群组的都算绑定
  const linked = (x: string) => personaCards(x).length > 0 || personaGroups(x).length > 0;
  const shown = ids.filter((x) => matchText(q, personaName(x), personaTitle(x)) && (f === 'all' || linked(x) === (f === 'linked'))).sort((a, b) => rank(a) - rank(b));
  // 只对看得到的这些操作：勾了以后又搜索、筛选掉的不算
  const chosen = managing ? shown.filter((x) => picked.includes(x)) : [];
  const manage = (v: boolean) => { setManaging(v); setPicked([]); };
  const remove = async () => {
    try {
      if ((await deletePersonas(chosen, () => { personaTick.value++; }, () => setBusy(true))).length) manage(false);
    } finally { setBusy(false); personaTick.value++; }
  };
  // 几百个人设时先画 60 个，往下滚再加。电脑上的人设面板是列表自己滚，手机和工具箱里是外面那层滚
  const listRef = useRef<HTMLElement | null>(null);
  const [n, setN, end] = useBatch(listRef as RefObject<HTMLElement>, shown.length, 60, keep.n);
  useEffect(() => { keep.n = n; keep.q = q; keep.f = f; }, [n, q, f]);
  const create = async () => {
    setBusy(true);
    const still = stay();
    try {
      const nid = await createPersona({ name: t('新人设'), description: '' });
      personaTick.value++;
      // 传头像时要等：等的时候去了别处，就不把人拉过来
      if (!still()) return;
      nameFocus.value = nid;
      onPick(nid);
    } catch (e) { toast('error', t('没能创建人设。请再试一次。（{error}）', { error: (e as Error).message })); } finally { setBusy(false); }
  };
  return (
    <div class="rbt-pe-list" ref={(el) => { listRef.current = el && (nav ? el.closest<HTMLElement>('.rbt-sheet-body, .rbt-body') ?? scroller() : el); }}>
      {!managing && ids.length > 0 && <GlobalPick ids={ids} />}
      <Section title={t('人设库')}>
        <div class="rbt-pe-rows">
      <div class={`rbt-side-tools ${isPhone() ? 'phone' : ''}`}>
        <SideTop q={q} setQ={(v) => { setQ(v); setN(60); }} placeholder={t('搜索人设')} label={t('搜索人设')} />
        <SideFilter value={f} onChange={(v) => { setF(v); setN(60); }}
          options={[{ value: 'all', label: t('全部') }, { value: 'linked', label: t('已绑定角色') }, { value: 'free', label: t('未绑定角色') }]} />
        <SideBar count={t('{n} 个人设', { n: shown.length })} managing={managing} onManage={busy ? undefined : () => manage(!managing)}>
          <button type="button" class="rbt-btn rbt-side-act rbt-pe-new" disabled={busy} aria-label={t('新建人设')} onClick={() => void create()}><i class="fa-solid fa-plus" aria-hidden="true" /> {t('新建')}</button>
        </SideBar>
      </div>
      {shown.slice(0, n).map((x) => {
        const cards = personaCards(x);
        const max = nav ? 3 : 1; // 左边窄栏：地方留给名字
        const title = personaTitle(x);
        const desc = personaDesc(x).slice(0, 200).replace(/\{\{user\}\}/gi, () => personaName(x)).trim();
        const row = (
          <>
            <img class="rbt-pe-av" src={personaThumb(x)} alt="" loading="lazy" />
            <span class="rbt-pe-rt">
              <span class="rbt-pe-rn"><b>{personaName(x)}</b>
                {x === now && <span class="rbt-pe-live sm">{t('当前')}</span>}
                {x === def && <span class="rbt-pe-global"><i class="fa-solid fa-crown" aria-hidden="true" />{t('全局')}</span>}
              </span>
              {(title || desc) && <small>{title && <em>{title}</em>}{title && desc && ' · '}{desc}</small>}
            </span>
            {cards.length > 0 && <span class="rbt-avstack" title={cards.map((c) => c.name).join('、')}>{cards.slice(0, max).map((c) => <img key={c.avatar} src={thumbnailUrl(c.avatar)} alt="" loading="lazy" />)}{cards.length > max && <span class="rbt-avstack-more">+{cards.length - max}</span>}</span>}
          </>
        );
        if (managing) {
          const on = picked.includes(x);
          return (
            <label key={x} data-persona={x} class={`rbt-pe-row ${on ? 'on' : ''}`}>
              <input type="checkbox" class="rbt-side-check" checked={on} disabled={busy} onChange={() => setPicked((c) => (c.includes(x) ? c.filter((k) => k !== x) : [...c, x]))} />
              {row}
            </label>
          );
        }
        return (
          <button type="button" key={x} data-persona={x} class={`rbt-pe-row ${x === cur ? 'on' : ''}`} onClick={() => onPick(x)}>
            {row}{nav && <i class="fa-solid fa-chevron-right rbt-pe-go" aria-hidden="true" />}
          </button>
        );
      })}
      {end}
      {!shown.length && ids.length > 0 && <div class="rbt-pe-none">{q && f === 'all' ? t('没有名字里带「{q}」的人设。', { q }) : t('没有符合的人设。')}</div>}
      {managing && (
        <ManageBar label={t('对选中的人设')} count={t('全选@@短')}
          all={{ state: pickState(chosen.length, shown.length), disabled: busy || !shown.length, onClick: () => setPicked(chosen.length === shown.length ? [] : shown) }}>
          <ManageBtn danger icon="fa-trash-can" disabled={busy || !chosen.length} onClick={() => void remove()}>{busy ? t('正在删除…') : chosen.length ? t('删除 ({n})', { n: chosen.length }) : t('删除')}</ManageBtn>
        </ManageBar>
      )}
        </div>
      </Section>
    </div>
  );
}

/** 一个人设的编辑界面：人设面板右边、全局工具箱里都用它。onOpen = 复制后打开新的那个，onGone = 删除后去哪 */
export function PersonaEditor({ id, onOpen, onGone, onCard }: { id: string; onOpen: (id: string) => void; onGone: (next: string) => void; /** 点专用角色卡的名字：打开它的角色档案。不传就不能点 */ onCard?: (avatar: string) => void }) {
  // 复制要等一会儿：等完时已经看别的了，就不再跳
  const here = useRef(true);
  useEffect(() => () => { here.current = false; }, []);
  void personaTick.value;
  const [busy, setBusy] = useState(false);
  if (pu().personas?.[id] === undefined) return null;
  const run = async (f: () => Promise<unknown> | unknown) => {
    setBusy(true);
    try { await f(); } catch (e) { toast('error', t('没能保存人设「{name}」。请再试一次。（{error}）', { name: personaName(id), error: (e as Error).message })); } finally { setBusy(false); personaTick.value++; }
  };
  // 和当前聊天有关的操作都走这里。换聊天时画面可能慢一步：显示的还是上一个存档，就只重画，不动新存档
  const seen = chatId();
  const runHere: Run = async (f) => { if (chatId() !== seen) { personaTick.value++; return; } await run(f); };
  const now = chatPersona();
  const isNow = now === id;
  const img = personaImage(id);
  const target = chatTarget();
  const cards = personaCards(id);
  const locked = !!target && lockedId() === id;
  const copy = () => run(async () => {
    const to = t('{name} 副本', { name: personaName(id) });
    const nid = await createPersona({ name: to, description: personaDesc(id), from: id });
    toast('success', t('已复制成「{name}」。', { name: to }));
    if (here.current) onOpen(nid);
  });
  const isGlobal = globalId() === id;
  const toggleGlobal = () => runHere(async () => {
    const name = personaName(id);
    if (isGlobal) {
      pu().default_persona = null; ctx().saveSettingsDebounced();
      toast('success', t('「{name}」不再是全局人设。', { name }));
      return;
    }
    await setGlobalPersona(id);
    // 正在聊的这段还用别的人设时，说出原因
    const lockId = target ? lockedId() : '';
    const lockName = lockId && lockId !== id && pu().personas?.[lockId] !== undefined ? personaName(lockId) : '';
    const bound = target ? linkedPersonas(target.key) : [];
    const other = bound.length && !bound.includes(id) ? personaName(bound[0]) : '';
    const why = lockName ? t('这个存档还是用{other}，因为它锁定在这个存档。', { other: lockName })
      : other && target ? t('和{card}聊天时还是用{other}，因为{card}绑定了{other}。', { card: target.name, other }) : '';
    toast('success', t('「{name}」现在是全局人设：没有绑定人设、也没锁定的聊天都用它。', { name }) + why);
  });
  const use = () => runHere(() => loaded.personas?.setUserAvatar?.(id));
  return (
    <div class="rbt-pe-detail">
      <div class="rbt-pe-hero">
        <div class="rbt-pe-bg"><div class="rbt-pe-blur" style={{ backgroundImage: `url("${img}")` }} /></div>
        <div class="rbt-pe-hin">
          <div class="rbt-pe-htx">
            <h2 class="rbt-pe-name">{personaName(id)}</h2>
            {personaTitle(id) && <div class="rbt-pe-nick">{personaTitle(id)}</div>}
            {(isNow || isGlobal || cards.length > 0 || locked) && (
              <div class="rbt-pe-uses">
                {isNow && <span class="rbt-pe-use now"><i class="fa-solid fa-check" aria-hidden="true" />{t('当前人设')}</span>}
                {isGlobal && <span class="rbt-pe-use"><i class="fa-solid fa-crown" aria-hidden="true" />{t('全局人设')}</span>}
                {cards.map((c) => <span key={c.avatar} class="rbt-pe-use"><img src={thumbnailUrl(c.avatar)} alt="" />{t('绑定：{name}', { name: c.name })}</span>)}
                {locked && <span class="rbt-pe-use"><i class="fa-solid fa-lock" aria-hidden="true" />{t('锁定在存档「{name}」', { name: chatName() })}</span>}
              </div>
            )}
            {!isNow && pu().personas?.[now] !== undefined && <div class="rbt-pe-cur"><img src={personaImage(now)} alt="" />{t('当前人设：{name}', { name: personaName(now) })}</div>}
            <div class="rbt-pe-acts">
              {now && !isNow && <button type="button" class="rbt-btn rbt-btn-primary" disabled={busy} onClick={() => void use()}><i class="fa-solid fa-check" aria-hidden="true" /> {t('当前聊天换成这个人设')}</button>}
              <button type="button" class={`rbt-btn ${isGlobal ? 'rbt-pe-undo' : ''}`} disabled={busy} title={t('没有绑定人设、也没锁定的聊天都用它')} onClick={() => void toggleGlobal()}><i class={`fa-solid ${isGlobal ? 'fa-xmark' : 'fa-crown'}`} aria-hidden="true" /> {isGlobal ? t('取消全局人设') : t('设为全局人设')}</button>
              <button type="button" class="rbt-btn" disabled={busy} onClick={() => void copy()}><i class="fa-regular fa-copy" aria-hidden="true" /> {t('复制一份')}</button>
            </div>
          </div>
          <div class="rbt-pe-pic">
            <img src={img} alt="" />
            <button type="button" class="rbt-pe-cam" disabled={busy} onClick={async () => { const p = await pickAvatar(); if (p) await run(() => setPersonaAvatar(id, p)); }}><i class="fa-solid fa-camera" aria-hidden="true" />{t('换头像')}</button>
          </div>
        </div>
      </div>
      <div class="rbt-pe-body">
        <Profile id={id} run={run} />
        <Where id={id} run={runHere} isGlobal={isGlobal} toggleGlobal={toggleGlobal} onCard={onCard} />
        <More id={id} />
        <div class="rbt-pe-foot">
          <button type="button" class="rbt-btn rbt-btn-danger" disabled={busy} onClick={async () => {
            const rest = personaIds().filter((x) => x !== id);
            if ((await deletePersonas([id], () => { personaTick.value++; })).length) { onGone(currentPersona() && currentPersona() !== id ? currentPersona() : rest[0] ?? ''); personaTick.value++; }
          }}><i class="fa-regular fa-trash-can" aria-hidden="true" /> {t('删除人设')}</button>
        </div>
      </div>
    </div>
  );
}

type Run = (f: () => Promise<unknown> | unknown) => Promise<void>;

/** 输入框：回车保存，Esc 取消这次输入。 */
function fieldKeys(e: KeyboardEvent): void {
  const el = e.currentTarget as HTMLInputElement;
  if (e.isComposing) return; // 输入法还在选字：Esc、回车是给输入法的
  // 拦住：酒馆自己也会用 Esc 关面板
  if (e.key === 'Escape') { el.value = el.defaultValue; e.stopPropagation(); }
  if (e.key === 'Enter' || e.key === 'Escape') el.blur();
}

/** 名字、备注名、描述：直接改，离开输入框（或按回车）时保存。 */
function Profile({ id, run }: { id: string; run: Run }) {
  // 直接读酒馆存的那份：在酒馆原版面板里改过，这里跟着变，不会拿旧的盖回去
  const desc = personaDesc(id);
  const [, redraw] = useState(0);
  const tokens = useTokenCount(desc);
  const nameRef = useRef<HTMLInputElement>(null);
  const fresh = nameFocus.value === id;
  useLayoutEffect(() => {
    if (!fresh) return;
    nameFocus.value = '';
    nameRef.current?.focus();
    nameRef.current?.select();
  }, [fresh]);
  return (
    <section class="rbt-pe-card">
      <h4>{t('资料')}</h4>
      <label class="rbt-field">
        <span class="rbt-field-head"><span class="rbt-field-label">{t('名字')}</span><small class="rbt-field-hint">{t('发给 AI，作为故事里你的称呼')}</small></span>
        <input ref={nameRef} class="text_pole rbt-pe-name-in" key={`n${personaName(id)}`} defaultValue={personaName(id)} onKeyDown={fieldKeys}
          onBlur={(e) => { const el = e.currentTarget as HTMLInputElement; const v = el.value.trim(); if (v && v !== personaName(id)) void run(() => renamePersona(id, v)); else el.value = personaName(id); }} />
      </label>
      <label class="rbt-field">
        <span class="rbt-field-head"><span class="rbt-field-label">{t('备注名')}</span><small class="rbt-field-hint">{t('不发给 AI，用来区分同名人设')}</small></span>
        <input class="text_pole" key={`t${personaTitle(id)}`} defaultValue={personaTitle(id)} placeholder={t('选填')} onKeyDown={fieldKeys}
          onBlur={(e) => { const v = (e.currentTarget as HTMLInputElement).value.trim(); if (v !== personaTitle(id)) void run(() => setPersonaTitle(id, v)); }} />
      </label>
      <div class="rbt-field">
        <LongField title={t('描述')} sub={tokens === null ? personaName(id) : t('{name} · 约 {n} Token', { name: personaName(id), n: tokens })}
          head={<span class="rbt-field-head"><span class="rbt-field-label">{t('描述')}</span><small class="rbt-field-hint">{tokens === null ? t('发给 AI') : t('发给 AI · 约 {n} Token', { n: tokens })}</small></span>}
          rows={5} macros placeholder={t('简述人设的身份或背景。')} value={desc} onInput={(v) => { setPersonaDesc(id, v); redraw((n) => n + 1); }} />
      </div>
    </section>
  );
}

/** 哪些聊天会自动用这个人设：角色卡（一列卡）、锁定在这个存档、全局人设。几项可以同时设，每项右边一个按钮。 */
function Where({ id, run, isGlobal, toggleGlobal, onCard }: { id: string; run: Run; isGlobal: boolean; toggleGlobal: () => Promise<void>; onCard?: (avatar: string) => void }) {
  void personaTick.value;
  const [open, setOpen] = useState(false);
  const target = chatTarget();
  const cards = personaCards(id);
  const groups = personaGroups(id);
  const have = new Set(cards.map((c) => c.avatar));
  const locked = lockedId();
  const multi = !!pu().persona_allow_multi_connections;
  // 添加角色卡：正在聊的卡排最上面；没开「一张卡几个专用人设」时，写出加上会换掉谁
  const cur = target && !target.group ? target.key : '';
  const options: Opt[] = open ? allCharacters().filter((c) => !have.has(c.avatar))
    .sort((a, b) => Number(b.avatar === cur) - Number(a.avatar === cur))
    .map((c) => {
      const other = multi ? '' : boundPersonas(c.avatar).find((x) => x !== id) ?? '';
      const sub = [c.avatar === cur ? t('正在聊的卡') : '', other ? t('现在绑定的是{other}，加上会换成它', { other: personaName(other) }) : ''].filter(Boolean).join(' · ');
      return { key: c.avatar, title: c.name, sub: sub || undefined, lead: thumbnailUrl(c.avatar), onPick: () => { setOpen(false); void run(() => bind(c.avatar)); } };
    }) : [];
  // 绑定后，正在聊的就是这张卡、又没锁定别的人设：眼前这段聊天马上换过去（和打开这张卡时一样）
  const bind = async (avatar: string) => {
    bindPersona(id, avatar);
    if (target && !target.group && target.key === avatar && !locked && currentPersona() !== id) await loaded.personas?.setUserAvatar?.(id, { toastPersonaNameChange: false });
  };
  const unbind = async (avatar: string) => {
    unbindPersona(id, avatar);
    if (target && !target.group && target.key === avatar && !locked && currentPersona() === id) {
      const next = personaForChat(avatar, '');
      if (next && next !== id) await loaded.personas?.setUserAvatar?.(next, { toastPersonaNameChange: false });
    }
  };
  const unbindGroup = async (gid: string) => {
    const d = pu().persona_descriptions?.[id];
    if (d?.connections) d.connections = d.connections.filter((x: { type: string; id: string }) => !(x.type === 'group' && String(x.id) === gid));
    ctx().saveSettingsDebounced();
    if (target?.group && target.key === gid && !locked && currentPersona() === id) {
      const next = personaForChat(gid, '');
      if (next && next !== id) await loaded.personas?.setUserAvatar?.(next, { toastPersonaNameChange: false });
    }
  };
  const lock = async (on: boolean) => {
    if (on) await lockChatPersona(id);
    else {
      let follow = target ? personaForChat(target.key, '') : '';
      // 开了「一张角色卡可以有几个专用人设」、这张卡真有几个：和酒馆进聊天时一样问用哪个
      const several = target && multi ? linkedPersonas(target.key) : [];
      if (target && several.length > 1 && loaded.personas?.askForPersonaSelection) {
        const at = chatId();
        follow = await loaded.personas.askForPersonaSelection(t('选择人设'), t('「{card}」绑定了几个人设，选这个存档用哪个。', { card: target.name }), several, { highlightPersonas: true }) || globalId();
        if (chatId() !== at) return; // 选的时候换到别的聊天了
      }
      await lockChatPersona(null, follow);
    }
  };
  const name = personaName(id);
  const isLocked = !!target && locked === id;
  const lockedOther = locked && locked !== id && pu().personas?.[locked] !== undefined ? personaName(locked) : '';
  const def = globalId();
  // 从上到下就是酒馆选人设的顺序：存档锁定 > 角色卡 > 全局
  return (
    <section class="rbt-pe-card">
      <h4>{t('使用范围')}</h4>
      <div class="rbt-pe-hint">{t('这些聊天会自动用{name}', { name })}<br />{t('冲突时的优先顺序：存档 > 角色卡 > 全局')}</div>
      <div class="rbt-pe-wr" data-row="chat">
        <span class="rbt-pe-wic"><i class="fa-solid fa-lock" aria-hidden="true" /></span>
        <div class="rbt-pe-wt">
          <b>{target ? t('存档「{chat}」', { chat: chatName() }) : t('存档@@这段')}</b>
          <small>{!target ? t('打开一个存档后，可以在这里锁定')
            : isLocked ? t('已锁定{name}。{card}的其他存档不受影响', { name, card: target.name })
              : lockedOther ? t('已锁定{other}，所以不会用{name}', { other: lockedOther, name })
                : t('没有锁定人设。锁定后一直用{name}，{card}的其他存档不受影响', { name, card: target.name })}</small>
          {target && (
            <button type="button" class={`rbt-btn rbt-btn-small rbt-pe-act ${isLocked ? 'rbt-pe-undo' : ''}`} onClick={() => void run(() => lock(!isLocked))}>
              <i class={`fa-solid ${isLocked ? 'fa-xmark' : 'fa-lock'}`} aria-hidden="true" /> {isLocked ? t('取消锁定') : lockedOther ? t('改为锁定{name}', { name }) : t('锁定{name}', { name })}
            </button>
          )}
        </div>
      </div>
      <div class="rbt-pe-wr" data-row="cards">
        <span class="rbt-pe-wic"><i class="fa-solid fa-address-card" aria-hidden="true" /></span>
        <div class="rbt-pe-wt">
          <b>{t('角色卡')}</b>
          <small>{cards.length || groups.length ? t('和这些角色卡聊天时用{name}', { name }) : t('没有添加角色卡。添加后，和它聊天时用{name}', { name })}</small>
          {cards.length + groups.length > 0 && (
            <div class="rbt-pe-chips">
              {cards.map((c) => (
                <span key={c.avatar} class="rbt-pe-chip">
                  {onCard ? <button type="button" class="rbt-pe-chip-card" title={t('角色档案')} onClick={() => onCard(c.avatar)}><img src={thumbnailUrl(c.avatar)} alt="" />{c.name}<i class="fa-solid fa-chevron-right" aria-hidden="true" /></button>
                    : <><img src={thumbnailUrl(c.avatar)} alt="" />{c.name}</>}
                  <button type="button" aria-label={t('解除和「{card}」的绑定', { card: c.name })} title={t('解除和「{card}」的绑定', { card: c.name })} onClick={() => void run(() => unbind(c.avatar))}><i class="fa-solid fa-xmark" aria-hidden="true" /></button>
                </span>
              ))}
              {groups.map((g) => (
                <span key={g.id} class="rbt-pe-chip"><i class="fa-solid fa-user-group" aria-hidden="true" />{g.name}
                  <button type="button" aria-label={t('解除和「{card}」的绑定', { card: g.name })} title={t('解除和「{card}」的绑定', { card: g.name })} onClick={() => void run(() => unbindGroup(g.id))}><i class="fa-solid fa-xmark" aria-hidden="true" /></button>
                </span>
              ))}
            </div>
          )}
          <Popup title={t('添加角色卡')} placeholder={t('搜角色卡')} open={open} onClose={() => setOpen(false)} options={options} cls="rbt-pe-addpick">
            <button type="button" class="rbt-btn rbt-btn-small rbt-pe-act rbt-pe-addcard" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}><i class="fa-solid fa-plus" aria-hidden="true" /> {t('添加角色卡')}</button>
          </Popup>
        </div>
      </div>
      <div class="rbt-pe-wr" data-row="global">
        <span class="rbt-pe-wic"><i class="fa-solid fa-crown" aria-hidden="true" /></span>
        <div class="rbt-pe-wt">
          <b>{t('全局')}</b>
          <small>{def && pu().personas?.[def] !== undefined ? t('其他所有聊天都用{name}', { name: personaName(def) }) : t('没有设全局人设')}</small>
          <button type="button" class={`rbt-btn rbt-btn-small rbt-pe-act ${isGlobal ? 'rbt-pe-undo' : ''}`} onClick={() => void toggleGlobal()}><i class={`fa-solid ${isGlobal ? 'fa-xmark' : 'fa-crown'}`} aria-hidden="true" /> {isGlobal ? t('取消全局人设') : t('设为全局人设')}</button>
        </div>
      </div>
    </section>
  );
}

const POSITIONS = [
  { value: 0, label: t('提示词里（人设描述的位置）') },
  { value: 2, label: t('作者注释上面') },
  { value: 3, label: t('作者注释下面') },
  { value: 4, label: t('聊天里的指定深度') },
  { value: 9, label: t('不发给 AI') },
];
const ROLES = [{ value: 0, label: t('系统') }, { value: 1, label: t('用户') }, { value: 2, label: t('AI') }];

/** 更多设置：描述放在提示词哪里、人设世界书、把这个存档里旧消息的名字改成它、原版高级设置。默认收起。 */
function More({ id }: { id: string }) {
  void personaTick.value;
  const [open, setOpen] = useState(false);
  const depthRef = useRef<HTMLInputElement>(null);
  const p = personaPlace(id);
  const isNow = currentPersona() === id;
  const inChat = !!ctx().getCurrentChatId?.();
  const books = bookNames();
  const pos = p.position === 1 ? 0 : p.position;
  // 酒馆原版面板只能改正在用的人设：看的是别的，先问要不要换过去，不然会改错人
  const seen = chatId();
  // 点的这一刻还是这个存档、用的还是这个人设才改，不然会改到别的存档的旧消息
  const syncNames = () => { if (chatId() === seen && currentPersona() === id) document.getElementById('sync_name_button')?.click(); else personaTick.value++; };
  const original = async () => {
    // 点的这一刻再看是谁：酒馆换人设后要过一会儿才通知
    if (currentPersona() !== id) {
      if (!(await confirmText(t('切换人设并打开原版界面？'), t('酒馆只能编辑当前人设。继续会切换到「{name}」。', { name: personaName(id) }), t('切换并打开')))) return;
      await loaded.personas?.setUserAvatar?.(id);
      personaTick.value++;
      if (currentPersona() !== id) return;
    }
    // 三栏界面关着时，看到的本来就是原版面板，不用改「用哪个版本」
    if (shellOn.value) setPeMode('st');
    openDrawer('persona');
  };
  return (
    <section class={`rbt-pe-card rbt-pe-more ${open ? 'open' : ''}`}>
      <button type="button" class="rbt-pe-morehead" aria-expanded={open} onClick={() => setOpen(!open)}>
        <b>{t('更多设置')}</b>
        {!open && <small>{t('描述放在提示词哪里 · 人设世界书 · 把这个存档里旧消息的名字改成它 · 原版高级设置')}</small>}
        <i class={`fa-solid ${open ? 'fa-chevron-up' : 'fa-chevron-down'}`} aria-hidden="true" />
      </button>
      {open && (
        <div class="rbt-pe-morebody">
          <div class="rbt-pe-mrow">
            <span class="rbt-pe-ml">{t('描述放在提示词哪里')}</span>
            <Select title={t('描述放在提示词哪里')} value={pos} options={POSITIONS} onChange={(v) => { setPersonaPlace(id, { position: Number(v) }); personaTick.value++; }} />
          </div>
          {pos === 4 && (
            <div class="rbt-pe-mrow">
              <span class="rbt-pe-ml">{t('深度和角色')}</span>
              <input ref={depthRef} class="text_pole rbt-wi-num" type="number" min={0} max={999} key={`d${p.depth}`} defaultValue={String(p.depth)} aria-label={t('深度')}
                onKeyDown={fieldKeys}
                onBlur={(e) => { const n = Math.max(0, Math.round(Number((e.currentTarget as HTMLInputElement).value))); if (Number.isFinite(n) && n !== p.depth) { setPersonaPlace(id, { depth: n }); personaTick.value++; } }} />
              <span class="rbt-wi-unit">{t('条消息之前，作为')}</span>
              <Select title={t('角色')} value={p.role} options={ROLES} onChange={(v) => { setPersonaPlace(id, { role: Number(v) }); personaTick.value++; }} />
            </div>
          )}
          <div class="rbt-pe-mrow">
            <span class="rbt-pe-ml">{t('人设世界书')}</span>
            <Select title={t('人设世界书')} value={p.lorebook} options={[{ value: '', label: t('无') }, ...books.map((b) => ({ value: b, label: b }))]}
              onChange={(v) => { setPersonaPlace(id, { lorebook: String(v) }); personaTick.value++; }} />
          </div>
          <div class="rbt-pe-mrow">
            <span class="rbt-pe-ml">{t('旧消息的名字')}</span>
            <button type="button" class="rbt-btn rbt-btn-small" disabled={!isNow || !inChat} onClick={syncNames}>{t('把这个存档里旧消息的名字改成它')}</button>
            {(!isNow || !inChat) && <small class="rbt-muted">{!inChat ? t('先进入要改的存档') : t('先换成这个人设')}</small>}
          </div>
          <div class="rbt-pe-mrow">
            <span class="rbt-pe-ml">{t('原版高级设置')}</span>
            <button type="button" class="rbt-btn rbt-btn-small" onClick={() => void original()}><i class="fa-solid fa-right-left" aria-hidden="true" /> {t('打开原版界面')}</button>
          </div>
        </div>
      )}
    </section>
  );
}

/** 标题栏右边「⚙ 人设通用设置」（手机上写「设置」）：对所有人设都起作用的开关和备份。 */
export function PersonaSettingsButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" class="rbt-wi-globalbtn" title={t('人设通用设置')} aria-label={t('人设通用设置')} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <i class="fa-solid fa-gear" aria-hidden="true" /><span>{isPhone() ? t('设置') : t('人设通用设置')}</span>
      </button>
      {open && <Sheet title={t('人设通用设置')} sub={t('对所有人设都起作用')} onClose={() => setOpen(false)}><PersonaSettings /></Sheet>}
    </>
  );
}

/** 开关写到酒馆自己的勾选框上（触发它的处理，存设置），读也从 power_user 读。 */
function stCheck(id: string, key: string, v: boolean): void {
  const $ = window.jQuery;
  const el = document.getElementById(id) as HTMLInputElement | null;
  if ($ && el) $(el).prop('checked', v).trigger('input');
  else { pu()[key] = v; ctx().saveSettingsDebounced(); }
  personaTick.value++;
}

function PersonaSettings() {
  void personaTick.value;
  const p = pu();
  return (
    <div class="rbt-pe-gs">
      <div class="rbt-wi-grp">
        <div class="rbt-wi-grow-row chk"><CheckRow checked={!!p.persona_show_notifications} onChange={(v) => stCheck('persona_show_notifications', 'persona_show_notifications', v)}
          label={t('自动换人设时弹出提示')} detail={t('进入聊天、因为绑定或锁定换了人设时，右上角提示一下')} /></div>
        <div class="rbt-wi-grow-row chk"><CheckRow checked={!!p.persona_allow_multi_connections} onChange={(v) => stCheck('persona_allow_multi_connections', 'persona_allow_multi_connections', v)}
          label={t('一张角色卡可以绑定几个人设')} detail={t('打开这样的卡时，让你选这次用哪个')} /></div>
        <div class="rbt-wi-grow-row chk"><CheckRow checked={!!p.persona_auto_lock} onChange={(v) => stCheck('persona_auto_lock', 'persona_auto_lock', v)}
          label={t('手动换人设时，顺便锁定在这个存档')} detail={t('以后打开这个存档，都用你换上的人设')} /></div>
      </div>
      <h4>{t('备份')}</h4>
      <div class="rbt-pe-gsbtns">
        <button type="button" class="rbt-btn" onClick={() => document.getElementById('personas_backup')?.click()}><i class="fa-solid fa-file-export" aria-hidden="true" /> {t('备份所有人设')}</button>
        <button type="button" class="rbt-btn" onClick={() => document.getElementById('personas_restore')?.click()}><i class="fa-solid fa-file-import" aria-hidden="true" /> {t('从备份恢复')}</button>
      </div>
      <small class="rbt-muted">{t('备份是一个文件，里面有所有人设的名字、描述和设置，不含头像图片。')}</small>
    </div>
  );
}
