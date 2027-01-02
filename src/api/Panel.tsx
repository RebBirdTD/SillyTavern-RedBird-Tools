/**
 * 红鸟版 API 页面：左栏「API」和全局工具箱「API」是同一页，排法和人设一样。
 * 左边：全局 API、API 连接库（酒馆的连接配置）。右边：选中那个的详情。手机上先列表，点进去是详情。
 * 正在连着的那个可以直接改，填好点「连接并保存」才生效；别的要先换过去（酒馆一次只连一个）。
 * 酒馆自己的表单不搬进来：少用的选项在「打开原版界面」里，一项都不少。
 */
import { signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { cleanUrl, ENDPOINTS, hostOf, isLocal, keyAt, keyless, OFFICIAL_URL, orderApis, type Pair, PROXY_SOURCES, sameHost, validUrl, viaProxy } from '../core/apiProfile';
import type { ModelChoice } from '../core/cards';
import { t } from '../i18n/i18n';
import { APP_NAME, ctx, currentCharacter, toast, settings } from '../st/st';
import { allCharacters, archiveVersion, thumbnailUrl } from '../tools/cards/cards';
import { envReport } from '../tools/env/env';
import { heldByCard, holdsOther, inTurn, modelHolder } from '../tools/env/setup';
import { activeConnection, apiConnected, connState, currentModel, modelLabel, modelsApply, presetBindsConnection, sameModel, setModel, SOURCE_LABEL, stModelList, withoutModelGuard } from '../tools/model';
import { Btn, LinkBtn } from '../ui/Btn';
import { CheckRow, Empty, GlobalTag, ManageBar, ManageBtn, NavRow, NowTag, pickState, Tag } from '../ui/common';
import { TextInput } from '../ui/Field';
import { Fold } from '../ui/Fold';
import { matchText, Section } from '../ui/pages/parts';
import { MenuHead, Popup, Select, type Opt } from '../ui/pages/setupParts';
import { detailStack } from '../ui/views';
import { countAll, ListBar, SidePanel, SideRow } from '../ui/SidePanel';
import { bindCard, bindPreset, boundCards, boundPresets, ccPresets, editing, globalApi, globalModel, holdNote, leaveUnsaved, openNative, removeApis, setDefaultModel, unbindCard, unbindPreset, useAsGlobal } from './actions';
import { apiTick, autoName, blocked, bump, canEditUrl, connecting, copySaved, type Draft, isOpen, keyNow, keysOf, keyStray, lastFailed, liveConn, liveId, manageKeys, nameTaken, nativeError, nativeProxyOn, ownForm, type Profile, profiles, profilesOn, proxyPassKnown, reconnect, renameSaved, savedPair, saveLive, sitesOf, sourceLabel, sourceNow, sourceOptions, switching, tryConnect, updateSaved, urlNow } from './bridge';

/** 选中的：连接配置的编号；LIVE = 现在用的、没有保存过的；NEW = 新建 */
export const LIVE = 'live', NEW = 'new';
export const apiSel = signal('');
/** 手机：正在看详情 */
export const apiDetail = signal(false);
/** 第一次用、正在填：连接一开始就不算「什么都没设置过」了，页面不能跟着换掉，填的会丢 */
const filling = signal(false);
/** 正在提交的是哪一页：连接时会试着换地址、换密钥，「现在是哪个」会变几次，这时页面不能跟着换，填的会丢 */
const sent = signal('');
export function openApi(id: string): void { sent.value = ''; apiSel.value = id; apiDetail.value = true; }

/** 读酒馆数据的组件都要先叫它：没读到信号的组件，父级重画时会被跳过 */
const followSt = () => { void apiTick.value; void archiveVersion.value; void envReport.value; void switching.value; };

const Row = ({ k, children, end }: { k: string; children: ComponentChildren; end?: ComponentChildren }) => (
  <div class="rbt-api-kv"><span>{k}</span><div>{children}</div>{end}</div>
);
const testMessage = () => document.getElementById('test_api_button')?.click();

/** 什么都还没设置过 */
export function firstUse(): boolean {
  return !apiConnected() && !connecting.value && !profiles().length && !lastFailed.value && !sourceOptions().some((o) => !o.value.includes(':') && keysOf(o.value).length)
    && !liveConn().url.replace(OFFICIAL_URL[liveConn().source] ?? '', '');
}
/** 现在连着的是哪一份。正打开编辑的，来源和地址真的换过去了才算；没换的，测试、附加参数会用到另一个 API 上 */
const nowId = (): string => liveId() || (isOpen(editing.value) ? editing.value : '');
/** 现在这个没有保存过，要在列表里单独占一行 */
const hasLive = (): boolean => !firstUse() && !nowId();
/** 没保存过的叫什么：地址，官方的用来源名 */
const liveName = (): string => {
  if (!modelsApply()) return activeConnection().api;
  const c = liveConn();
  return (c.source === 'custom' || viaProxy(c)) && c.url ? hostOf(c.url) : c.source === 'custom' ? t('自定义@@来源') : sourceLabel(c.source);
};
const liveSub = (): string => { const a = activeConnection(); const c = liveConn(); return [modelsApply() && c.source === 'custom' ? t('自定义@@来源') : modelsApply() ? sourceLabel(c.source) : '', heldByCard('model') === null && !globalApi() ? globalModel()?.model ?? a.model : a.model].filter(Boolean).join(' · '); };
/** 全局 API 的名字 */
function globalName(): string {
  const id = globalApi();
  const p = profiles().find((x) => x.id === id);
  if (p) return p.name;
  const m = globalModel();
  if (!m || heldByCard('model') === null) return liveName();
  return (m.at?.url && (m.source === 'custom') ? hostOf(m.at.url) : '') || (SOURCE_LABEL[m.source] ?? m.source);
}

// ---------------------------------------------------------- 左边 ---

/** 选模型：有列表的从列表里选，没有的自己填 */
function ModelSelect({ value, list, disabled, onPick }: { value: string; list: { id: string; label: string }[]; disabled?: boolean; onPick: (m: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const close = () => setOpen(false);
  const pick = async (m: string) => { close(); if (!m || m === value) return; setBusy(m); try { await onPick(m); } finally { setBusy(''); bump(); } };
  return (
    <Popup title={t('使用的模型')} placeholder={t('搜索模型')} open={open} onClose={close} cls="rbt-select"
      options={list.map((o) => ({ key: o.id, title: o.label, selected: o.id === value, onPick: () => void pick(o.id) }))}
      bottom={<><MenuHead>{list.length ? t('列表里没有，手动填写') : t('手动填写')}</MenuHead><OwnModel value={value} onUse={(m) => void pick(m)} /></>}>
      <button type="button" class={`rbt-pick-box sm ${open ? 'open' : ''}`} disabled={disabled || !!busy} aria-busy={!!busy || undefined} aria-haspopup="listbox" aria-expanded={open} aria-label={t('使用的模型')} onClick={() => setOpen(!open)}>
        <span class={`rbt-pick-v ${value || busy ? '' : 'rbt-muted'}`}>{busy || value || t('选择模型')}</span>
        {busy ? <span class="rbt-spin rbt-pick-ar" role="status" aria-label={t('正在换')} /> : <i class={`fa-solid ${open ? 'fa-chevron-up' : 'fa-chevron-down'} rbt-pick-ar`} aria-hidden="true" />}
      </button>
    </Popup>
  );
}
function OwnModel({ value, onUse }: { value: string; onUse: (m: string) => void }) {
  const [v, setV] = useState(value);
  return (
    <div class="rbt-menu-form">
      <TextInput value={v} placeholder={t('模型名')} aria-label={t('模型名')} onInput={(e) => setV(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter' && v.trim()) onUse(v.trim()); }} />
      <Btn kind="primary" small disabled={!v.trim()} onClick={() => onUse(v.trim())}>{t('使用')}</Btn>
    </div>
  );
}
/** 这个 API 能选哪些模型。「自定义」的列表来自现在连着的地址，没连着的不能拿来用 */
const modelsFor = (source: string, live: boolean) => (live || source !== 'custom' ? stModelList(source) : []);

function GlobalCard() {
  followSt();
  const [busy, setBusy] = useState(false);
  const list = profiles();
  const id = globalApi();
  const held = heldByCard('model');
  const g = globalModel();
  const live = id ? id === liveId() : held === null;
  const options = [...(id ? [] : [{ value: '', label: globalName(), sub: t('未保存') }]), ...list.map((p) => ({ value: p.id, label: p.name, sub: p.where }))];
  const pick = async (v: string) => { const p = list.find((x) => x.id === v); if (!p) return; setBusy(true); try { await useAsGlobal(p); } finally { setBusy(false); bump(); } };
  const cur = currentCharacter();
  const now = apiLabelNow();
  return (
    <Section title={t('全局 API')} hint={t('默认应用于所有角色卡，单独绑定的 API 优先。')}>
      <div class="rbt-api-glob">
        <div><span>API</span><Select title={t('全局 API')} value={id} disabled={busy || !!switching.value || !list.length} onChange={(v) => void pick(v)} options={options} /></div>
        {(g || modelsApply()) && <div><span>{t('使用的模型')}</span><ModelSelect value={g?.model ?? ''} list={modelsFor(g?.source ?? liveConn().source, live)} disabled={busy || !!switching.value} onPick={(m) => setDefaultModel(id, m)} /></div>}
      </div>
      {held !== null && cur && <small class="rbt-muted">{settings().profiles[String(cur.avatar)]?.model?.follow ? t('「{name}」绑定了模型 {model}，API 跟随全局。', { name: held, model: settings().profiles[String(cur.avatar)]!.model!.model })
        : modelHolder() === 'card' ? t('「{name}」用的是它绑定的「{api}」。离开这张卡后，换回全局 API。', { name: held, api: now })
        : t('「{name}」用的是当前预设绑定的「{api}」。离开这张卡后，换回全局 API。', { name: held, api: now })}</small>}
    </Section>
  );
}
const apiLabelNow = (): string => profiles().find((p) => p.id === liveId())?.name ?? liveName();

type Filter = 'all' | 'linked' | 'free';
/** 搜索和筛选记着：看完一个回来还在原处 */
const at = { q: '', f: 'all' as Filter };

function Library({ cur, phone }: { cur: string; phone: boolean }) {
  followSt();
  const [q, setQ] = useState(at.q);
  const [f, setF] = useState<Filter>(at.f);
  const [managing, setManaging] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => { at.q = q; at.f = f; }, [q, f]);
  const now = nowId();
  const glob = globalApi();
  const all = orderApis(profiles(), now, glob);
  const users = new Map<string, { avatar: string; name: string }[]>();
  for (const c of boundCards()) if (c.model.profile) users.set(c.model.profile, [...users.get(c.model.profile) ?? [], c]);
  const live = hasLive();
  const hits = all.filter((p) => matchText(q, p.name, p.where, p.label, p.conn.model ?? ''));
  const shown = hits.filter((p) => f === 'all' || users.has(p.id) === (f === 'linked'));
  const liveShown = live && f !== 'linked' && matchText(q, liveName(), liveSub()) && !managing;
  const chosen = shown.filter((p) => picked.includes(p.id)).map((p) => p.id);
  const manage = (v: boolean) => { setManaging(v); setPicked([]); };
  const del = async () => { setBusy(true); try { if (await removeApis(chosen)) manage(false); } finally { setBusy(false); bump(); } };
  const icon = <span class="rbt-api-ic"><i class="fa-solid fa-plug" aria-hidden="true" /></span>;
  return (
    <Section title={t('API 连接库')}>
      <div class="rbt-pe-rows">
        <ListBar side phone={phone} q={q} setQ={setQ} placeholder={t('搜索 API 或模型')} managing={managing} noManage={busy || !all.length} onManage={() => manage(!managing)}
          add={<Btn disabled={!!switching.value} onClick={() => openApi(NEW)}><i class="fa-solid fa-plus" aria-hidden="true" /> {t('新建')}</Btn>}
          filter={f} onFilter={setF} filters={[{ value: 'all', label: countAll(hits.length + (live && matchText(q, liveName(), liveSub()) ? 1 : 0)) }, { value: 'linked', label: t('已绑定角色') }, { value: 'free', label: t('未绑定角色') }]} />
        {liveShown && <SideRow id={LIVE} name={liveName()} art={icon} selected={cur === LIVE} nav={phone} onClick={() => openApi(LIVE)} sub={liveSub()}
          tags={<>{apiConnected() && <NowTag />}{!glob && heldByCard('model') === null && <GlobalTag />}<Tag>{t('未保存')}</Tag></>} />}
        {shown.map((p) => {
          const who = users.get(p.id) ?? [];
          return <SideRow key={p.id} id={p.id} name={p.name} art={icon} selected={!managing && cur === p.id} nav={phone} onClick={() => openApi(p.id)}
            pick={managing ? { on: picked.includes(p.id), toggle: () => setPicked(picked.includes(p.id) ? picked.filter((x) => x !== p.id) : [...picked, p.id]), disabled: busy } : undefined}
            tags={(p.id === now || p.id === glob) && <>{p.id === now && <NowTag />}{p.id === glob && <GlobalTag />}</>}
            sub={p.gone ? <span class="rbt-danger">{t('保存的密钥已删除')}</span> : [p.where, p.conn.model].filter(Boolean).join(' · ')}
            trail={switching.value === p.id ? <span class="rbt-spin" role="status" aria-label={t('正在换')} /> : who.length > 0 && <span class="rbt-avstack" title={who.map((c) => c.name).join('、')}>{who.slice(0, 3).map((c) => <img key={c.avatar} src={thumbnailUrl(c.avatar)} alt="" loading="lazy" />)}{who.length > 3 && <span class="rbt-avstack-more">+{who.length - 3}</span>}</span>} />;
        })}
        {!shown.length && !liveShown && <Empty>{all.length || live ? t('没有符合的 API') : t('暂无 API。点「新建」添加。')}</Empty>}
        {managing && <ManageBar label={t('对选中的 API')} count={t('全选@@短')} all={{ state: pickState(chosen.length, shown.length), disabled: busy || !shown.length, onClick: () => setPicked(chosen.length === shown.length ? [] : shown.map((p) => p.id)) }}>
          <ManageBtn danger icon="fa-trash-can" disabled={busy || !chosen.length} onClick={() => void del()}>{chosen.length ? t('删除 ({n})', { n: chosen.length }) : t('删除')}</ManageBtn>
        </ManageBar>}
      </div>
    </Section>
  );
}

// ---------------------------------------------------------- 详情 ---

function State() {
  followSt();
  if (connecting.value || switching.value) return <p class="rbt-api-st wait" role="status"><span class="rbt-spin" aria-hidden="true" />{t('正在连接')}</p>;
  const { on, unchecked, status } = connState();
  if (on) return <p class={`rbt-api-st ${unchecked ? 'wait' : ''}`}><i class={`fa-solid ${unchecked ? 'fa-circle-info' : 'fa-check'}`} aria-hidden="true" />{unchecked ? (/URL/.test(status) ? t('地址格式不对') : liveConn().source === 'custom' ? t('还没验证') : t('密钥已保存，还没验证')) : t('已连接')}</p>;
  const why = nativeError();
  return lastFailed.value ? <p class="rbt-api-st bad" role="status"><i class="fa-solid fa-circle-exclamation" aria-hidden="true" />{why || t('没有连上')}</p>
    : <p class="rbt-api-st wait"><i class="fa-solid fa-plug-circle-xmark" aria-hidden="true" />{t('未连接')}</p>;
}

/** 酒馆现在给这个来源用的地址 */
const urlFor = (source: string) => (source === sourceNow() ? urlNow(source) : source === 'custom' ? '' : ENDPOINTS[source] ? urlNow(source) : OFFICIAL_URL[source] ?? '');
/** 酒馆现在给这个来源用的地址和密钥。没连着「自定义」时，说不准那把密钥是哪个地址的；酒馆自动换上的那把也是 */
const pairNow = (source: string): Pair => ({ source, url: urlFor(source), key: (source === 'custom' && source !== sourceNow()) || keyStray(source) ? '' : keyNow(source) });
/** 官方地址和它的密钥。有两个站的、自定义的没有这一对 */
const official = (source: string): Pair | undefined => (OFFICIAL_URL[source] ? { source, url: OFFICIAL_URL[source]!, key: keyNow(source) } : undefined);
/** 选了一种来源，还什么都没填：官方的是官方地址，就算现在这个来源正走着代理 */
const startOf = (source: string): Pair => (source === 'custom' ? { source, url: '', key: '' } : official(source) ?? pairNow(source));
/** 打开编辑的那一份：地址和密钥都用它自己存的。没记地址的，只有一个官方地址的来源才知道是哪里 */
function pairOf(p: Profile): Pair {
  const source = p.conn.source;
  const s = savedPair(p.id) ?? { source, url: '', key: '' };
  const sole = source !== 'custom' && !sitesOf(source);
  const url = s.url || (source === 'custom' ? '' : OFFICIAL_URL[source] ?? urlFor(source));
  return { source, url, key: ((s.url || sole) && s.key) || (url ? keyAt(source, url, [pairNow(source), official(source)]) : '') };
}
const sourceOpts = (fresh: boolean) => sourceOptions().filter((o) => !fresh || !o.value.startsWith('api:')).map((o) => (o.value === 'custom' ? { value: o.value, label: t('自定义@@来源'), sub: t('大多数中转选这个') } : o));

/** 表单里填着的。from：上一个填完整的地址，看是不是换了服务器 */
interface Filled { source: string; url: string; from: string; key: KeyDraft }
const filled = (x: Pair): Filled => ({ source: x.source, url: x.url, from: x.url, key: { id: x.key, typed: null } });

/**
 * 备注名、来源、地址、密钥。新建和改现在用的是同一张表。
 * 填的先留在这里，连上了才算数；没连上就换回原来的 API，填的还在，接着改。
 */
function Form({ p, fresh, first = 'custom', onDirty, onDone }: { p?: Profile; fresh: boolean; first?: string; /** 填的和正连着的不是同一组 */ onDirty?: (v: boolean) => void; onDone: (id: string) => void }) {
  followSt();
  const now = pairNow(sourceNow());
  // 打开编辑的，要连着的真的是它才算存好了：密钥换过一把的，填的和现在一样也还没存进去
  const apart = !fresh && !!p && editing.value === p.id && liveId() !== p.id;
  // 没动过时摆出来的，跟着酒馆变：新建的是空的，打开编辑、地址还没换过去的是它自己存的，别的是现在用着的
  const start = fresh ? startOf(first) : apart && p!.conn.source && !isOpen(p!.id) ? pairOf(p!) : now;
  // 动过的。null = 没动过
  const [mine, setMine] = useState<Filled | null>(null);
  const { source, url, key, from } = mine ?? filled(start);
  const keyFor = (s: string, u: string) => keyAt(s, u, [start, fresh && s === 'custom' ? undefined : pairNow(s), official(s)]);
  const [name, setName] = useState(p?.name ?? '');
  const [err, setErr] = useState<{ title: string; text?: string; chat?: string } | null>(null);
  const [sending, setSending] = useState(false);

  const keys = keysOf(source);
  const own = ownForm(source) || (!fresh && source === now.source && nativeProxyOn());
  const site = OFFICIAL_URL[source];
  const relay = (u: string) => PROXY_SOURCES.includes(source) && !!cleanUrl(u) && cleanUrl(u) !== cleanUrl(site ?? '');
  const proxied = relay(url);
  const noKeyHere = keyless(source, url);
  const newKey = key.typed?.trim() ?? '';
  const chosen = proxied || noKeyHere || key.typed !== null ? undefined : keys.find((k) => k.id === key.id);
  // 密钥框里空着、而酒馆正用着一把，也是不一样
  const keyDiff = proxied || noKeyHere ? !!newKey : !!newKey || (chosen?.id ?? '') !== keyNow(source);
  const diff = source !== now.source ? 1 + Number(!!newKey) : Number(cleanUrl(url) !== cleanUrl(now.url)) + Number(keyDiff);
  const changed = fresh ? 0 : Math.max(diff, Number(apart));
  const dirty = changed > 0;
  useEffect(() => { onDirty?.(dirty); return () => onDirty?.(false); }, [dirty]);
  // 离开时连着的就是它：没有改到一半的
  useEffect(() => () => { if (p && editing.peek() === p.id && liveId() === p.id) editing.value = ''; }, []);
  const canSave = profilesOn();
  const clear = () => setErr(null);

  const edit = (x: Filled | null) => { clear(); setMine(x); };
  const type = (k: KeyDraft) => edit({ source, url, from, key: k });
  const changeSource = (v: string) => edit(filled(!fresh && v === start.source ? start : startOf(v)));
  const changeUrl = (v: string) => {
    const to = v.trim() || site || ''; // 官方来源的地址删空了，连的是官方
    if (!validUrl(to) || sameHost(to, from)) { edit({ source, url: v, from, key }); return; }
    // 换了服务器：选着的那把是给原来的地址用的，换成和新地址成对的，没有就空着。手填的留着（多半是在改填错的地址）；
    // 但在官方和代理之间换时也清掉，两边的密钥不是一回事
    const id = keyFor(source, to);
    edit({ source, url: v, from: to, key: { id, typed: id || relay(to) !== relay(from) ? null : key.typed } });
  };
  const reset = () => { edit(null); if (apart) editing.value = ''; setName(p?.name ?? ''); };
  const commitName = () => {
    if (!p || name.trim() === p.name) return;
    if (!name.trim()) { setName(p.name); return; }
    if (!renameSaved(p.id, name)) setErr({ title: t('已有同名的 API，请换一个名字。') });
  };
  const go = async (save: boolean) => {
    if (canEditUrl(source) && !validUrl(url) && (source === 'custom' || url.trim())) { setErr({ title: t('请填写完整的地址，以 https:// 或 http:// 开头') }); return; }
    const noKey = proxied ? !newKey && !proxyPassKnown(url) && !isLocal(url) : !noKeyHere && !newKey && !chosen && !isLocal(url);
    if (noKey) { setErr({ title: keys.length && !proxied ? t('请选择这个地址的密钥，或者填一把新的') : t('请填写密钥') }); return; }
    if (save && !p && name.trim() && nameTaken(name.trim())) { setErr({ title: t('已有同名的 API，请换一个名字。') }); return; }
    clear(); setSending(true);
    sent.value = p?.id ?? (fresh ? NEW : LIVE);
    if (p) editing.value = p.id; // 没连上时，正用着的可能已经不是它了：接着改的还是这一份
    if (fresh && firstUse()) filling.value = true;
    const d: Draft = { source, url, keyId: chosen?.id ?? '', newKey, fresh: !p };
    try {
      if (fresh && !await leaveUnsaved()) return;
      // 正在聊的卡用着自己的 API：新的只存下来，存好换回卡的
      // 连接、保存排一条队，中间不能插进换卡
      let id = '';
      const r = await inTurn(async () => {
        const mine = heldByCard('model') !== null;
        const own = fresh && mine && canSave && save ? currentModel() : null;
        const x = await tryConnect(d);
        if (!x.ok || !save || !canSave) return x;
        if (p) await updateSaved(p.id, { keepModel: mine, whole: true });
        else id = await saveLive(name);
        if (own && id && !sameModel(currentModel(), own)) await withoutModelGuard(() => setModel(own));
        return x;
      });
      if (!r.ok) { setErr({ title: fresh || !p ? t('没有连上，API 还没保存') : t('没有连上，改动还没保存'), text: r.why || t('检查地址和密钥，再试一次。'), chat: r.back ? t('聊天还在使用「{name}」。', { name: r.back }) : undefined }); return; }
      editing.value = '';
      if (!save || !canSave) { onDone(LIVE); return; }
      if (p) { onDone(p.id); return; }
      if (!id) toast('error', t('已连接，但没能保存这个 API。请再试一次。'), APP_NAME);
      onDone(id || LIVE);
    } finally { sent.value = ''; setSending(false); bump(); }
  };
  const busy = sending || connecting.value || !!switching.value;
  return (
    <section class="rbt-pe-card rbt-api-form" aria-busy={busy || undefined}>
      {canSave && <Row k={t('备注名')}><TextInput autocomplete="off" aria-label={t('备注名')} value={name} placeholder={fresh ? t('可不填，例如：朋友的中转') : t('可不填，默认 {name}', { name: autoName() })}
        onInput={(e) => { clear(); setName(e.currentTarget.value); }} onBlur={commitName} onKeyDown={(e) => { if (e.key === 'Enter') commitName(); }} /></Row>}
      <Row k={t('来源')}><Select title={t('来源')} value={source} disabled={busy} onChange={changeSource} options={sourceOpts(fresh)} /></Row>
      {own ? <div class="rbt-api-own-note"><p>{t('这个来源的地址和密钥，要在酒馆的原版界面里填写。')}</p>{p?.gone && <p class="rbt-danger">{t('保存的密钥已删除。请在原版界面里重新填好地址和密钥，存成新的连接配置，再删除这一份。')}</p>}<Btn onClick={() => void openNative(p)}>{t('打开原版界面')} <i class="fa-solid fa-chevron-right" aria-hidden="true" /></Btn></div> : <>
        <Row k={t('地址')}>
          {sitesOf(source) ? <Select title={t('地址')} value={url} disabled={busy} onChange={(v) => edit(filled({ source, url: v, key: keyFor(source, v) }))} options={Object.values(sitesOf(source)!).map((u) => ({ value: u, label: u }))} />
            : <TextInput type="url" inputMode="url" autocomplete="off" spellcheck={false} aria-label={t('地址')} value={url} readOnly={!canEditUrl(source) || busy} placeholder={site ?? t('例如：https://api.example.com/v1')} onInput={(e) => changeUrl(e.currentTarget.value)} />}
          {proxied && site && <small class="rbt-api-note"><LinkBtn disabled={busy} onClick={() => edit(filled({ source, url: site, key: keyFor(source, site) }))}>{t('恢复官方地址')}</LinkBtn></small>}
        </Row>
        {/* 在「管理」里加的密钥会马上启用，用到酒馆现在连着的地址上：这里填的是别的地址时不放 */}
        <Row k={t('密钥')} end={keys.length && !proxied && !noKeyHere && source === now.source && cleanUrl(url) === cleanUrl(now.url) ? <Btn disabled={busy} onClick={() => { if (p) editing.value = p.id; manageKeys(source); }}>{t('管理')}</Btn> : undefined}>
          {noKeyHere ? <span class="rbt-api-text">{t('不用密钥')}</span> : keys.length && !proxied ? <KeyPick keys={keys} value={key} disabled={busy} paired={keyFor(source, url.trim() || site || '')} onChange={type} />
            : <TextInput autocomplete="off" spellcheck={false} aria-label={t('密钥')} value={key.typed ?? ''} readOnly={busy} placeholder={proxied && proxyPassKnown(url) ? t('已填写，留空则不变') : isLocal(url) ? t('可不填') : t('例如：sk-…')} onInput={(e) => type({ id: '', typed: e.currentTarget.value })} />}
        </Row>
      </>}
      {err && <div class="rbt-api-err" role="alert"><i class="fa-solid fa-circle-exclamation" aria-hidden="true" /><div><b>{err.title}</b>{err.text && <span>{err.text}</span>}{err.chat && <small>{err.chat}</small>}</div></div>}
      {!own && fresh && <div class="rbt-api-acts"><Btn kind="primary" disabled={busy} onClick={() => void go(true)}>{busy ? t('正在连接') : canSave ? t('连接并保存') : t('连接')}</Btn><small class="rbt-api-note">{heldByCard('model') === null ? t('连接成功后会设为全局 API，模型可以再选') : canSave ? t('连接成功后会保存。当前聊天继续使用它绑定的 API') : t('连接成功后，当前聊天会使用它，模型可以再选')}</small></div>}
      {!own && !fresh && changed > 0 && (
        <div class="rbt-api-bar"><span>{t('{n} 处改动', { n: changed })}<small>{t('还没生效')}</small></span>
          <div class="rbt-api-acts"><Btn kind="quiet" disabled={busy} onClick={reset}>{t('取消')}</Btn>{!p && canSave && <Btn disabled={busy} onClick={() => void go(false)}>{t('只连接')}</Btn>}
            <Btn kind="primary" disabled={busy} onClick={() => void go(true)}>{busy ? t('正在连接') : canSave ? t('连接并保存') : t('连接')}</Btn></div></div>
      )}
      {!fresh && !p && canSave && !changed && !ownForm(source) && apiConnected() && <div class="rbt-api-acts"><Btn kind="primary" disabled={busy} onClick={() => void (async () => {
        if (name.trim() && nameTaken(name.trim())) { setErr({ title: t('已有同名的 API，请换一个名字。') }); return; }
        const id = await inTurn(() => saveLive(name)); if (id) onDone(id); else setErr({ title: t('没能保存。请再试一次。') });
      })()}>{t('保存这个 API')}</Btn><small class="rbt-api-note">{t('不保存也能聊天。保存后，换成别的 API 也能再换回来。')}</small></div>}
    </section>
  );
}

const keyText = (k: ReturnType<typeof keysOf>[number]) => `${k.label || t('未命名')}${k.tail ? ` · ${t('尾号 {tail}', { tail: k.tail })}` : ''}`;
interface KeyDraft { id: string; typed: string | null }
/** paired：这个地址配着的那把，不填新的了就回到它 */
function KeyPick({ keys, value, paired, disabled, onChange }: { keys: ReturnType<typeof keysOf>; value: KeyDraft; paired: string; disabled: boolean; onChange: (k: KeyDraft) => void }) {
  if (value.typed !== null) return <div class="rbt-api-typed"><TextInput autocomplete="off" spellcheck={false} aria-label={t('密钥')} value={value.typed} readOnly={disabled} placeholder={t('例如：sk-…')} onInput={(e) => onChange({ id: '', typed: e.currentTarget.value })} />
    <Btn disabled={disabled} onClick={() => onChange({ id: paired, typed: null })}>{t('选择已保存的密钥')}</Btn></div>;
  return <Select title={t('密钥')} value={value.id} disabled={disabled} placeholder={t('选择密钥')} onChange={(v) => onChange(v === '+' ? { id: '', typed: '' } : { id: v, typed: null })}
    options={[...keys.map((k) => ({ value: k.id, label: keyText(k) })), { value: '+', label: t('填一把新的密钥') }]} />;
}

/** 没在用的：名字可以改，别的要先换过去（酒馆一次只连一个，不换过去验证不了） */
function Saved({ p }: { p: Profile }) {
  followSt();
  const [name, setName] = useState(p.name);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const held = heldByCard('model') !== null;
  const key = keysOf(p.conn.source).find((k) => k.id === p.conn.key);
  const commit = () => { if (!name.trim()) { setName(p.name); return; } setErr(renameSaved(p.id, name) ? '' : t('已有同名的 API，请换一个名字。')); };
  const edit = async () => {
    setBusy(true);
    const native = blocked(p.id) === 'native'; // 换不过去，也没有表单可填：说明一句就好
    try { if (!await useAsGlobal(p, { stay: true }) && (native || liveId() !== p.id && !isOpen(p.id))) return; editing.value = p.id; } finally { setBusy(false); bump(); }
  };
  const lostRelay = viaProxy(p.conn) && p.where === p.label;
  const ro = (k: string, v: ComponentChildren) => <Row k={k}><span class="rbt-api-text">{v}</span></Row>;
  return (
    <section class="rbt-pe-card rbt-api-form">
      <Row k={t('备注名')}><TextInput autocomplete="off" aria-label={t('备注名')} value={name} onInput={(e) => { setErr(''); setName(e.currentTarget.value); }} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); }} />
        {err && <small class="rbt-danger">{err}</small>}</Row>
      {ro(t('来源'), p.conn.source === 'custom' ? t('自定义@@来源') : p.label)}
      {ro(p.conn.source === 'vertexai' && !viaProxy(p.conn) ? t('地区') : t('地址'), lostRelay ? '—' : (viaProxy(p.conn) ? p.where : p.conn.source === 'vertexai' ? p.raw['api-url'] : p.conn.url) ?? (p.where !== p.label ? p.where : OFFICIAL_URL[p.conn.source]) ?? '—')}
      {p.gone && !p.conn.source && <p class="rbt-danger">{t('保存的密钥已删除。请在原版界面里重新填好地址和密钥，存成新的连接配置，再删除这一份。')}</p>}
      {p.conn.source && ro(t('密钥'), p.gone ? <span class="rbt-danger">{t('保存的密钥已删除')}</span> : lostRelay ? <span class="rbt-danger">{t('代理预设「{name}」已删除', { name: p.conn.proxy! })}</span> : viaProxy(p.conn) ? t('在代理预设「{name}」里', { name: p.conn.proxy! }) : key ? keyText(key) : t('未指定密钥'))}
      <div class="rbt-api-acts"><Btn disabled={busy || held || !!switching.value} onClick={() => void edit()}>{busy ? t('正在连接') : t('切换并编辑')}</Btn>
        <small class="rbt-api-note">{held ? holdNote() : t('会先把全局 API 换成「{name}」。', { name: p.name })}</small></div>
    </section>
  );
}
/** 换过去了，只是没连上（或者密钥已经删掉）：来源已经是它的 */

function Scope({ p, onCard }: { p: Profile; onCard: (avatar: string) => void }) {
  followSt();
  const [open, setOpen] = useState<'card' | 'preset' | ''>('');
  const cards = boundCards().filter((c) => c.model.profile === p.id);
  const pres = boundPresets().filter((x) => x.model.profile === p.id);
  if (!p.conn.source) return null;
  const close = () => setOpen('');
  const have = new Set(cards.map((c) => c.avatar));
  const cardOpts: Opt[] = open === 'card' ? allCharacters().filter((c) => !have.has(c.avatar)).map((c) => ({ key: c.avatar, title: c.name, lead: thumbnailUrl(c.avatar), onPick: () => { close(); void bindCard(p, { avatar: c.avatar, name: c.name }); } })) : [];
  const preOpts: Opt[] = open === 'preset' ? ccPresets().filter((n) => !pres.some((x) => x.name === n)).map((n) => ({ key: n, title: n, onPick: () => { close(); void bindPreset(p, n); } })) : [];
  // 绑定的模型和这个 API 的默认模型不一样时才写出来
  const other = (m: ModelChoice) => m.model && m.model !== p.conn.model && <small>{m.model}</small>;
  const off = !presetBindsConnection();
  return (
    <section class="rbt-pe-card">
      <h4>{t('使用范围')}</h4>
      <div class="rbt-pe-hint">{t('优先顺序：角色卡 > 预设 > 全局')}</div>
      <div class="rbt-pe-wr"><span class="rbt-pe-wic"><i class="fa-solid fa-address-card" aria-hidden="true" /></span><div class="rbt-pe-wt"><b>{t('角色卡')}</b>
        {cards.length > 0 && <div class="rbt-pe-chips">{cards.map((c) => <span key={c.avatar} class="rbt-pe-chip"><button type="button" class="rbt-pe-chip-t" title={t('角色档案')} onClick={() => onCard(c.avatar)}><img src={thumbnailUrl(c.avatar)} alt="" /><span>{c.name}</span>{other(c.model)}</button>
          <button type="button" class="rbt-pe-chip-x" aria-label={t('解除和「{card}」的绑定', { card: c.name })} title={t('解除和「{card}」的绑定', { card: c.name })} onClick={() => void unbindCard(c)}><i class="fa-solid fa-xmark" aria-hidden="true" /></button></span>)}</div>}
        <Popup title={t('添加角色卡')} placeholder={t('搜角色卡')} open={open === 'card'} onClose={close} options={cardOpts} cls="rbt-pe-addpick">
          <Btn small aria-haspopup="listbox" aria-expanded={open === 'card'} onClick={() => setOpen(open === 'card' ? '' : 'card')}><i class="fa-solid fa-plus" aria-hidden="true" /> {t('添加角色卡')}</Btn></Popup></div></div>
      <div class="rbt-pe-wr"><span class="rbt-pe-wic"><i class="fa-solid fa-sliders" aria-hidden="true" /></span><div class="rbt-pe-wt"><b>{t('预设')}</b>
        {off && <small>{t('「换预设时，API 和模型也跟着换」已关闭，绑定不会生效。')}</small>}
        {pres.length > 0 && <div class="rbt-pe-chips">{pres.map((x) => <span key={x.name} class="rbt-pe-chip"><span class="rbt-pe-chip-t"><i class="fa-solid fa-sliders" aria-hidden="true" /><span>{x.name}</span>{other(x.model)}</span>
          <button type="button" class="rbt-pe-chip-x" aria-label={t('解除和「{card}」的绑定', { card: x.name })} title={t('解除和「{card}」的绑定', { card: x.name })} onClick={() => void unbindPreset(x.name)}><i class="fa-solid fa-xmark" aria-hidden="true" /></button></span>)}</div>}
        {!off && <Popup title={t('添加预设')} placeholder={t('搜索预设')} open={open === 'preset'} onClose={close} options={preOpts} folders="preset" cls="rbt-pe-addpick">
          <Btn small aria-haspopup="listbox" aria-expanded={open === 'preset'} onClick={() => setOpen(open === 'preset' ? '' : 'preset')}><i class="fa-solid fa-plus" aria-hidden="true" /> {t('添加预设')}</Btn></Popup>}</div></div>
    </section>
  );
}

const box = (id: string) => document.getElementById(id) as HTMLInputElement | null;
/** 高级：改的都是酒馆自己的控件。这个 API 已经保存过的，改完顺手存进去，不然下次换回来又变回原样 */
function Advanced({ p, live, dirty }: { p?: Profile; live: boolean; /** 表单里填着别的：附加参数改的是正连着的那个 */ dirty: boolean }) {
  followSt();
  const post = document.getElementById('custom_prompt_post_processing') as HTMLSelectElement | null;
  const extra = document.getElementById('customize_additional_parameters');
  const n = Number(/\d+/.exec(extra?.querySelector('.additional_parameters_count')?.textContent ?? '')?.[0] ?? 0);
  const chat = live && ctx().mainApi === 'openai' && !ownForm(sourceNow());
  const usable = (el: HTMLElement | null) => !!el && el.style.display !== 'none' && !el.classList.contains('displayNone') && !el.closest('[style*="display: none"]:not(#rm_api_block)');
  const keep = async () => { if (p) await inTurn(async () => { if (liveId() === p.id) await updateSaved(p.id, { keepModel: heldByCard('model') !== null }); }); bump(); };
  const params = async () => {
    extra?.click();
    // 在弹窗里改完关上以后再存
    await new Promise((r) => setTimeout(r, 600));
    while (document.querySelector('dialog[open]')) await new Promise((r) => setTimeout(r, 300));
    await keep();
  };
  const check = (id: string, label: string, detail?: string) => { const el = box(id); return el && <CheckRow label={label} detail={detail} checked={el.checked} onChange={() => { el.click(); bump(); }} />; };
  return (
    <section class="rbt-pe-card rbt-api-adv">
      <Fold level="card" title={t('高级')} sub={live ? t('提示词后处理 · 附加参数 · 原版界面') : t('原版界面@@入口')}>
        {chat && post && <Row k={t('提示词后处理')}><Select title={t('提示词后处理')} value={post.value} options={[...post.options].map((o) => ({ value: o.value, label: o.textContent?.trim() ?? o.value }))}
          onChange={(v) => { window.jQuery?.(post).val(v).trigger('change'); void keep(); }} /><small class="rbt-api-note">{t('发送前把消息整理成 API 接受的格式。API 报消息格式错误时再改。')}</small></Row>}
        {chat && extra && usable(extra) && <button type="button" class="rbt-api-go" disabled={dirty} onClick={() => void params()}><span>{t('附加参数')}</span><small>{dirty ? t('连接后可以设置') : n ? t('{n} 项', { n }) : t('无')}</small><i class="fa-solid fa-chevron-right" aria-hidden="true" /></button>}
        <button type="button" class="rbt-api-go" onClick={() => void openNative(p)}><span>{t('打开原版界面')}</span><small>{t('这个来源的其他选项')}</small><i class="fa-solid fa-chevron-right" aria-hidden="true" /></button>
      </Fold>
      {live && ctx().mainApi === 'openai' && <Fold level="card" title={t('所有 API 共用的设置')}>
        {check('auto-connect-checkbox', t('打开酒馆时自动连接'))}
        {check('bind_preset_to_connection', t('换预设时，API 和模型也跟着换'), t('关闭后，换预设不会改变 API'))}
        {check('cc_sort_models', t('模型列表按字母排序'))}
        {check('cc_group_models', t('模型列表按厂商分组'))}
      </Fold>}
    </section>
  );
}

/** 第一步：你的 API 是哪一种。选了以后来源和地址先填好，都还能改 */
function Kinds({ onPick }: { onPick: (source: string) => void }) {
  const [more, setMore] = useState(false);
  const have = new Set(sourceOptions().map((o) => o.value));
  const official: Opt[] = ['openai', 'claude', 'makersuite', 'deepseek', 'xai', 'mistralai', 'moonshot', 'zai', 'siliconflow'].filter((s) => have.has(s)).map((s) => ({ key: s, title: sourceLabel(s), onPick: () => onPick(s) }));
  return (
    <div class="rbt-api-kinds">
      <Popup title={t('官方 API')} open={more} onClose={() => setMore(false)} options={official} noSearch cls="rbt-select">
        <NavRow icon="fa-building" title={t('官方 API')} sub={['OpenAI', 'Claude', 'Gemini', 'DeepSeek'].join(t('、'))} onClick={() => setMore(!more)} />
      </Popup>
      <NavRow icon="fa-tower-broadcast" title={t('中转 API')} sub={t('别人给你的一个地址和一把密钥')} onClick={() => onPick('custom')} />
      {have.has('openrouter') && <NavRow icon="fa-route" title="OpenRouter" sub={t('一把密钥用很多家的模型')} onClick={() => onPick('openrouter')} />}
      <NavRow icon="fa-desktop" title={t('自己电脑上的模型')} sub={['Ollama', 'LM Studio', 'KoboldCpp'].join(t('、'))} onClick={() => onPick('local')} />
    </div>
  );
}

function Create({ onDone }: { onDone: (id: string) => void }) {
  followSt();
  const [kind, setKind] = useState('');
  const first = filling.value || firstUse();
  return (
    <div class="rbt-api-d">
      <div class="rbt-api-head"><h2>{first ? t('连接一个 AI 模型') : t('新建 API')}</h2>{first && !kind && <p>{t('酒馆自己不带模型，连接以后才能聊天。')}</p>}</div>
      {!kind ? <section class="rbt-pe-card"><h4>{t('你的 API 是哪一种？')}</h4><Kinds onPick={setKind} /></section>
        : <><Btn kind="quiet" class="rbt-api-back" onClick={() => setKind('')}><i class="fa-solid fa-chevron-left" aria-hidden="true" /> {t('换一种 API')}</Btn><Form key={kind} fresh first={kind === 'local' ? 'custom' : kind} onDone={onDone} /></>}
      <div class="rbt-api-acts"><Btn kind="quiet" onClick={() => void openNative()}>{t('打开原版界面')} <i class="fa-solid fa-chevron-right" aria-hidden="true" /></Btn></div>
    </div>
  );
}

function Detail({ id, onCard, onGone }: { id: string; onCard: (avatar: string) => void; onGone: (next: string) => void }) {
  followSt();
  const [busy, setBusy] = useState(false);
  const [rev, setRev] = useState(0);
  const [dirty, setDirty] = useState(false);
  const p = profiles().find((x) => x.id === id);
  const now = liveId();
  // 正在聊的卡用着别的 API 时，编辑到一半的也先收起来：连接一换，换掉的是那张卡的
  const edit = (!!editing.value && editing.value === id && !holdsOther(id)) || sent.value === id;
  const live = id === LIVE || nowId() === id;
  const glob = globalApi();
  const isGlobal = p ? glob === p.id : !glob && heldByCard('model') === null;
  const chat = p ? !!p.conn.source : modelsApply();
  const source = p?.conn.source ?? liveConn().source;
  const model = isGlobal ? globalModel()?.model ?? '' : p ? p.conn.model ?? '' : liveConn().model;
  const on = apiConnected();
  const wait = connecting.value || !!switching.value || busy;
  const run = async (f: () => Promise<unknown>) => { setBusy(true); try { await f(); } finally { setBusy(false); bump(); } };
  const done = (next: string) => { setRev(rev + 1); onGone(next); };
  return (
    <div class="rbt-api-d">
      <div class="rbt-api-head">
        <h2>{p?.name ?? liveName()}</h2>
        <div class="rbt-api-tags">{live && on && <NowTag big>{t('当前 API')}</NowTag>}{isGlobal && <GlobalTag big>{t('全局 API')}</GlobalTag>}{!p && profilesOn() && <Tag class="big">{t('未保存')}</Tag>}</div>
        {live && <State />}
        <div class="rbt-api-acts">
          {p && !isGlobal && <Btn kind="primary" disabled={wait} onClick={() => void run(() => useAsGlobal(p))}>{busy ? t('正在连接') : t('设为全局 API')}</Btn>}
          {live && !on && !wait && !dirty && chat && <Btn onClick={reconnect}>{lastFailed.value ? t('重新连接') : t('连接')}</Btn>}
          {live && on && !wait && !dirty && chat && <Btn title={t('会产生一次请求，可能收费')} onClick={testMessage}>{t('发送测试消息')}</Btn>}
          {p && <Btn disabled={wait} onClick={() => { const n = copySaved(p.id); if (n) { toast('success', t('已复制成「{name}」。', { name: profiles().find((x) => x.id === n)?.name ?? '' }), APP_NAME); onGone(n); } }}>{t('复制一份')}</Btn>}
        </div>
        {live && on && !wait && !dirty && connState().unchecked && <small class="rbt-api-note">{source === 'custom' ? t('没有读到模型列表。发送测试消息可以验证地址和密钥，会产生一次请求，可能收费。') : t('发送测试消息可以验证密钥。会产生一次请求，可能收费。')}</small>}
      </div>
      {!profilesOn() && <p class="rbt-api-none">{t('酒馆自带的「连接配置」插件已停用，API 不能保存。')}</p>}
      {live || edit ? <Form key={`${id}:${rev}`} p={p} fresh={false} onDirty={setDirty} onDone={done} /> : p && <Saved key={p.id} p={p} />}
      {chat && !ownForm(source) && <section class="rbt-pe-card rbt-api-form"><h4>{t('模型')}</h4>
        <Row k={t('使用的模型')}><ModelSelect value={model} list={modelsFor(source, live && now === (p?.id ?? ''))} disabled={wait} onPick={(m) => setDefaultModel(p?.id ?? '', m)} /></Row></section>}
      {p ? <Scope p={p} onCard={onCard} /> : profilesOn() && <section class="rbt-pe-card"><h4>{t('使用范围')}</h4><div class="rbt-pe-hint">{t('保存后，可以绑定角色卡和预设。')}</div></section>}
      <Advanced p={p} live={live} dirty={dirty} />
      {p && <div class="rbt-api-acts"><Btn kind="danger" disabled={wait} onClick={() => void run(async () => { if (await removeApis([p.id])) onGone(''); })}><i class="fa-solid fa-trash-can" aria-hidden="true" /> {t('删除这个 API')}</Btn></div>}
    </div>
  );
}

// ---------------------------------------------------------- 整页 ---

export function ApiPage({ phone, onCard }: { phone: boolean; onCard: (avatar: string) => void }) {
  followSt();
  const first = filling.value || firstUse();
  const list = profiles();
  // 关掉以后再打开从列表开始；只是点进一张角色卡的，回来还在原来那个 API
  useEffect(() => () => { filling.value = false; if (!detailStack.peek().length) apiDetail.value = false; }, []);
  // 现在连着的变了、别处删了：选中的那个不在了就换成当前的
  let id = apiSel.value;
  const ok = id === NEW || (id === LIVE ? hasLive() : list.some((p) => p.id === id));
  if (!ok) id = hasLive() ? LIVE : liveId() || globalApi() || list[0]?.id || NEW;
  if (first) id = id === LIVE ? NEW : id;
  if (sent.value) id = sent.value;
  // 改到一半去看别的：下次回来重新读
  useEffect(() => { if (editing.value && id !== editing.value && id !== NEW && (liveId() || !isOpen(editing.value))) editing.value = ''; }, [id]);
  const next = (x: string) => { filling.value = false; if (x) openApi(x); else { apiSel.value = ''; apiDetail.value = false; } };
  const main = id === NEW ? <Create key="new" onDone={next} /> : <Detail key={id} id={id} onCard={onCard} onGone={next} />;
  if (first) return <div class="rbt-api-first">{main}</div>;
  return (
    <SidePanel phone={phone} detail={apiDetail.value} back={t('所有 API')} onBack={() => { apiDetail.value = false; }} mainKey={id}
      side={<div class="rbt-pe-list"><GlobalCard /><Library cur={phone ? '' : id} phone={phone} /></div>} main={main} />
  );
}
