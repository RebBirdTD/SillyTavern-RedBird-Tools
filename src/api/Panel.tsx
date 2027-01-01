/**
 * 红鸟版 API 面板。上面是现在聊天用的连接，下面是存好的几份配置（酒馆的连接配置），点「使用」才会换。
 * 「设置」和「新建」是同一张表：先填好，点「连接」才换上去。酒馆自己的表单接在最下面的「更多选项」里，一项都不少。
 */
import { signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { cleanUrl, hostOf, isLocal, OFFICIAL_URL, PROXY_SOURCES, sameHost, validUrl } from '../core/apiProfile';
import { t } from '../i18n/i18n';
import { confirmBox, ctx } from '../st/st';
import { activeConnection, apiConnected, connState, modelsApply, pickedModel, setModel, stModelList } from '../tools/model';
import { Btn, LinkBtn } from '../ui/Btn';
import { CheckRow } from '../ui/common';
import { TextInput } from '../ui/Field';
import { FoldHead } from '../ui/Fold';
import { MoreMenu } from '../ui/Menu';
import { MenuHead, Popup, Select } from '../ui/pages/setupParts';
import { apiTick, bump, canEditUrl, connect, connecting, type Draft, keysOf, lastFailed, liveConn, manageKeys, nativeError, ownForm, type Profile, profileAct, profiles, profilesOn, typeLabel, reconnect, sameProxy, selectedProfile,
  sitesOf, sourceLabel, sourceNow, sourceOptions, switching, urlNow, useProfile, useSource } from './bridge';

export const apiView = signal<'home' | 'settings' | 'new'>('home');
/** 「更多选项」开着：酒馆自己的表单接在下面 */
export const moreOpen = signal(false);
/** 表里填了还没连接的改动：下面「更新配置」和「高级」说的都是现在的连接，先不显示，免得以为存的是刚填的 */
const drafting = signal(false);

/** 什么都还没设置过：直接给一张空表 */
export function firstUse(): boolean {
  return !apiConnected() && !connecting.value && !profiles().length && !sourceOptions().some((o) => !o.value.includes(':') && keysOf(o.value).length) && !liveConn().url.replace(OFFICIAL_URL[liveConn().source] ?? '', '') && !lastFailed.value;
}
/** 现在这一页下面要不要接着显示酒馆自己的表单 */
export function nativeShown(): boolean {
  void apiTick.value;
  return apiView.value !== 'home' || firstUse() ? moreOpen.value || ownForm(sourceNow()) && apiView.value !== 'new' && !firstUse() : false;
}

/** 读酒馆数据的组件都要先叫它：没读到信号的组件，父级重画时会被跳过 */
const followSt = () => void apiTick.value;

const Row = ({ k, children, end }: { k: string; children: ComponentChildren; end?: ComponentChildren }) => (
  <div class="rbt-api-kv"><span>{k}</span><div>{children}</div>{end}</div>
);

const testMessage = () => document.getElementById('test_api_button')?.click();

// ---------------------------------------------------------- 主页 ---

function State() {
  followSt();
  if (connecting.value || switching.value) return <p class="rbt-api-st wait" role="status"><span class="rbt-spin" aria-hidden="true" />{t('正在连接')}</p>;
  const { on, unchecked, status } = connState();
  if (on) return <p class={`rbt-api-st ${unchecked ? 'wait' : ''}`}><i class={`fa-solid ${unchecked ? 'fa-circle-info' : 'fa-check'}`} aria-hidden="true" />{unchecked ? (/URL/.test(status) ? t('地址格式不对') : t('已填好，还没有验证')) : t('已连接@@API')}</p>;
  const why = nativeError();
  return lastFailed.value ? <p class="rbt-api-st bad" role="status"><i class="fa-solid fa-circle-exclamation" aria-hidden="true" />{why || t('没有连上')}</p>
    : <p class="rbt-api-st wait"><i class="fa-solid fa-plug-circle-xmark" aria-hidden="true" />{t('未连接')}</p>;
}

/** 模型：列表和酒馆「API」面板里的一样；「自定义」还可以自己填 */
function ModelPick() {
  followSt();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState('');
  const { source, model } = liveConn();
  const list = stModelList(source);
  const close = () => setOpen(false);
  const pick = async (m: string) => { close(); if (!m || m === model) return; setBusy(m); try { await setModel(pickedModel(source, m)); } finally { setBusy(''); bump(); } };
  const own = source === 'custom';
  return (
    <>
      <Popup title={t('模型')} open={open} onClose={close} cls="rbt-select"
        options={list.map((o) => ({ key: o.id, title: o.label, selected: o.id === model, onPick: () => void pick(o.id) }))}
        bottom={own ? <><MenuHead>{t('列表里没有，手动填写')}</MenuHead><OwnModel value={model} onUse={(m) => void pick(m)} /></> : undefined}>
        <button type="button" class={`rbt-pick-box ${open ? 'open' : ''}`} disabled={!!busy || (!list.length && !own)} aria-busy={!!busy || undefined} aria-haspopup="listbox" aria-expanded={open} aria-label={t('模型')} onClick={() => setOpen(!open)}>
          <span class={`rbt-pick-v ${model || busy ? '' : 'rbt-muted'}`}>{busy || model || t('选择模型')}</span>
          {busy ? <span class="rbt-spin rbt-pick-ar" role="status" aria-label={t('正在换')} /> : <i class={`fa-solid ${open ? 'fa-chevron-up' : 'fa-chevron-down'} rbt-pick-ar`} aria-hidden="true" />}
        </button>
      </Popup>
      {own && model && list.length > 0 && !list.some((o) => o.id === model) && <small class="rbt-api-note">{t('这个地址给出的模型列表里没有它')}</small>}
    </>
  );
}
function OwnModel({ value, onUse }: { value: string; onUse: (m: string) => void }) {
  const [v, setV] = useState(value);
  return (
    <div class="rbt-menu-form">
      <TextInput value={v} placeholder={t('模型名')} aria-label={t('模型名')} onInput={(e) => setV(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter') onUse(v.trim()); }} />
      <Btn kind="primary" small disabled={!v.trim()} onClick={() => onUse(v.trim())}>{t('使用')}</Btn>
    </div>
  );
}

/** 「文本补全」的 OpenRouter：同名的来源靠类型分开 */
const kind = (type: string, label: string): string => (typeLabel(type) === label ? `「${label}」` : t('「{type}」的 {source}', { type: typeLabel(type), source: label }));
/** 更新配置的后果，写在按钮旁边：原来存的没有了，连预设一起 */
const overwrites = (p: Profile): string => (p.preset && !(p.raw.exclude ?? []).includes('preset') ? t('更新配置会用当前的连接和预设，覆盖它原来存的') : t('更新配置会用当前的连接，覆盖它原来存的'));
/** 存的密钥已经删除了：换过去多半连不上，先问 */
const askGone = async (p: Profile, title: string, ok: string): Promise<boolean> => !p.gone || await confirmBox(title, t('它存的密钥已删除。'), t('换过去后可能连不上，需要在「设置」里重新选择密钥。'), ok);
const reload = async (p: Profile): Promise<void> => { if (await askGone(p, t('换回「{name}」里存的设置？', { name: p.name }), t('换回配置'))) await useProfile(p.id); };

/** 现在用的和选着的配置不一样：写清楚差在哪，给两个方向 */
function DiffBar({ p, diff }: { p: Profile; diff: string[] }) {
  if (connecting.value || switching.value) return null;
  const withPreset = <small>{overwrites(p)}</small>;
  // 现在的连接好好的，只是存着的那份缺了密钥：不是报错，更新一下就好
  if (p.gone && apiConnected()) return (
    <div class="rbt-api-bar"><span>{t('配置「{name}」里存的密钥已删除，当前连接不受影响。', { name: p.name })}{withPreset}</span>
      <div class="rbt-api-acts"><Btn onClick={() => profileAct('update')}>{t('更新配置')}</Btn></div></div>
  );
  if (!diff.length) return null;
  const main = String(ctx().mainApi ?? '');
  const now = main === 'openai' ? sourceLabel(liveConn().source) : activeConnection().api;
  const text = diff[0] === 'source' ? (p.type !== main ? t('配置「{name}」存的是{saved}，当前是{now}', { name: p.name, saved: kind(p.type, p.label), now: kind(main, now) }) : t('配置「{name}」存的是 {saved}，当前是 {now}', { name: p.name, saved: p.label, now }))
    : diff.length === 1 && diff[0] === 'model' ? t('「{name}」里存的是 {model}', { name: p.name, model: p.conn.model ?? '' })
    : t('{what}和「{name}」里存的不一样', { name: p.name, what: diff.map((d) => ({ source: t('来源'), url: t('地址'), key: t('密钥'), model: t('模型') }[d])).join(t('、')) });
  return (
    <div class="rbt-api-bar"><span>{text}{withPreset}</span>
      <div class="rbt-api-acts"><Btn onClick={() => profileAct('update')}>{t('更新配置')}</Btn><Btn onClick={() => void reload(p)}>{t('换回配置')}</Btn></div></div>
  );
}

function Current() {
  followSt();
  const sel = selectedProfile();
  const chat = modelsApply();
  const live = liveConn();
  const active = activeConnection();
  const relay = live.source === 'custom' || (PROXY_SOURCES.includes(live.source) && live.proxy !== 'None');
  const from = !chat ? active.api : live.source === 'custom' ? t('自定义@@来源') : sourceLabel(live.source);
  const host = chat ? (relay ? hostOf(live.url) : '') : '';
  // 地址或来源已经换掉了：标题写现在真正连的，不写配置的名字
  const named = sel && !sel.diff.includes('source') && !sel.diff.includes('url');
  const title = named ? sel.p.name : host || from;
  const sub = [named || host ? from : '', named ? host : '', !sel ? t('没有使用配置') : named ? '' : t('选中的配置：{name}', { name: sel.p.name })].filter(Boolean).join(' · ');
  const on = apiConnected();
  const busy = connecting.value || !!switching.value;
  return (
    <section class="rbt-api-sec" aria-label={t('当前连接')}>
      <div class="rbt-api-sh"><h3>{t('当前连接')}</h3></div>
      <div class="rbt-api-card">
        <div class="rbt-api-name"><div><b>{title}</b>{sub && <small>{sub}</small>}</div>
          <Btn onClick={() => { apiView.value = 'settings'; }}>{t('设置')}</Btn>
          {sel && <MoreMenu title={sel.p.name} disabled={busy} items={[
            { icon: 'fa-floppy-disk', text: t('更新配置'), sub: t('把当前的设置存进「{name}」', { name: sel.p.name }), onClick: () => profileAct('update') },
            { icon: 'fa-rotate-right', text: t('换回配置'), sub: t('放弃当前的改动，换回「{name}」里存的设置', { name: sel.p.name }), onClick: () => void reload(sel.p) },
            { icon: 'fa-pen', text: t('重命名，选择保存哪些内容'), next: true, onClick: () => profileAct('edit') },
            { icon: 'fa-copy', text: t('另存为新配置'), next: true, onClick: () => profileAct('create') },
            { icon: 'fa-link-slash', text: t('不使用配置'), sub: t('当前的设置不变'), onClick: () => void useProfile('') },
            { icon: 'fa-trash-can', text: t('删除配置'), danger: true, next: true, onClick: () => profileAct('delete') },
          ]} />}
        </div>
        <State />
        {!on && !busy && <div class="rbt-api-acts">
          {lastFailed.value && <small class="rbt-api-note">{profiles().some((p) => p.id !== sel?.p.id) ? t('检查地址和密钥，或者在下面换一份配置') : t('检查地址和密钥，再连接一次')}</small>}
          {chat && <Btn kind={lastFailed.value ? undefined : 'primary'} onClick={reconnect}>{lastFailed.value ? t('重新连接') : t('连接')}</Btn>}
          {lastFailed.value && <Btn onClick={() => { apiView.value = 'settings'; }}>{t('检查设置')}</Btn>}
        </div>}
        {on && !busy && chat && connState().unchecked && <div class="rbt-api-acts"><Btn onClick={testMessage}>{t('发送测试消息')}</Btn><small class="rbt-api-note">{t('会产生一次请求，可能收费')}</small></div>}
        {sel?.p.gone && !on && !busy && <p class="rbt-api-st bad"><i class="fa-solid fa-circle-exclamation" aria-hidden="true" />{t('「{name}」里存的密钥已删除，请在「设置」里重新选择', { name: sel.p.name })}</p>}
        {chat && (on || live.model) && <Row k={t('模型')}><ModelPick /></Row>}
        {!chat && active.model && <Row k={t('模型')}><span class="rbt-api-text">{active.model}</span></Row>}
        {sel && <DiffBar p={sel.p} diff={sel.diff} />}
        {!sel && profilesOn() && on && <div class="rbt-api-bar"><span>{t('可以直接聊天。保存为配置后，换了连接也能再换回来。')}</span><div class="rbt-api-acts"><Btn kind="primary" onClick={() => profileAct('create')}>{t('保存为配置')}</Btn></div></div>}
      </div>
    </section>
  );
}

async function pickProfile(p: Profile): Promise<void> {
  if (!await askGone(p, t('使用「{name}」？', { name: p.name }), t('使用'))) return;
  const sel = selectedProfile();
  // 选着的配置存的是别的站，等于现在这个没有保存
  if (!p.gone && (!sel || sel.diff.includes('source') || sel.diff.includes('url')) && apiConnected() && !await confirmBox(t('使用「{name}」？', { name: p.name }), t('当前连接还没有保存为配置。'), t('换走后想换回来，要重新填写地址、选择模型。'), t('使用'))) return;
  await useProfile(p.id);
}

function Others() {
  followSt();
  if (!profilesOn()) return null;
  const cur = selectedProfile()?.p.id;
  const list = profiles().filter((p) => p.id !== cur);
  const busy = !!switching.value;
  return (
    <section class="rbt-api-sec" aria-label={t('其他配置')}>
      <div class="rbt-api-sh"><h3>{cur ? t('其他配置') : t('配置')}</h3><Btn disabled={busy} onClick={() => { apiView.value = 'new'; }}><i class="fa-solid fa-plus" aria-hidden="true" /> {t('新建')}</Btn></div>
      {list.length ? <div class="rbt-api-rows">{list.map((p) => (
        <div class="rbt-api-row" key={p.id}>
          <span><b title={p.name}>{p.name}</b><small>{p.gone ? <span class="rbt-danger">{t('密钥已删除')}</span> : [p.conn.model, p.where].filter(Boolean).join(' · ')}</small></span>
          <Btn disabled={busy} aria-label={t('使用「{name}」', { name: p.name })} onClick={() => void pickProfile(p)}>{switching.value === p.id ? <span class="rbt-spin" role="status" aria-label={t('正在换')} /> : t('使用')}</Btn>
        </div>))}</div>
        : <p class="rbt-api-none">{cur ? t('还没有别的配置') : t('还没有保存过配置')}</p>}
    </section>
  );
}

// ---------------------------------------------------------- 填写 ---

const urlFor = (source: string) => (source === sourceNow() ? urlNow(source) : source === 'custom' ? '' : sitesOf(source) ? urlNow(source) : OFFICIAL_URL[source] ?? '');

function Form({ fresh }: { fresh: boolean }) {
  followSt();
  const start = sourceNow();
  const [source, setSource] = useState(fresh ? 'custom' : start);
  const live = liveConn();
  const was = fresh ? '' : urlFor(source);
  const [url, setUrl] = useState(fresh ? '' : was);
  const activeKey = (s: string) => (!fresh && s === start ? liveConn().key : keysOf(s).find((k) => k.active)?.id ?? '');
  const [keyId, setKeyId] = useState(fresh ? '' : activeKey(source));
  const [newKey, setNewKey] = useState('');
  const [model, setModelName] = useState('');
  const [err, setErr] = useState('');
  const [sending, setSending] = useState(false);
  // 在酒馆自己的表单里换了来源、密钥管理里增删了密钥：跟着变
  useEffect(() => { if (!fresh && start !== source && (ownForm(source) || ownForm(start))) { setSource(start); setUrl(urlFor(start)); setKeyId(activeKey(start)); } }, [start]);

  const keys = keysOf(source);
  const own = ownForm(source);
  const official = OFFICIAL_URL[source];
  const proxied = PROXY_SOURCES.includes(source) && !!cleanUrl(url) && cleanUrl(url) !== cleanUrl(official ?? '');
  const moved = canEditUrl(source) && !!url.trim() && !sameHost(url, fresh ? '' : was);
  const chosen = keys.find((k) => k.id === keyId);
  const dirty = fresh || source !== start || url.trim() !== was.trim() || !!newKey.trim() || keyId !== live.key;

  useEffect(() => { drafting.value = dirty && !fresh && !own; return () => { drafting.value = false; }; }, [dirty, own]);

  const changeSource = (v: string) => {
    setErr(''); setNewKey(''); setModelName('');
    if (ownForm(v)) { useSource(v); setSource(v); if (fresh) apiView.value = 'settings'; return; }
    setSource(v); setUrl(v === start && !fresh ? urlNow(v) : urlFor(v === start && fresh && v === 'custom' ? '' : v)); setKeyId(v === 'custom' && fresh ? '' : activeKey(v));
  };
  const changeUrl = (v: string) => {
    setErr(''); setUrl(v);
    // 换到别的服务器：原来那把密钥是给原来的站用的，要重新选
    if (validUrl(v)) setKeyId(!fresh && sameHost(v, was) ? activeKey(source) : source === 'custom' ? '' : activeKey(source));
  };
  const go = async () => {
    if (canEditUrl(source) && !validUrl(url) && (source === 'custom' || url.trim())) { setErr(t('请填写完整的地址，以 https:// 或 http:// 开头')); return; }
    if (proxied ? !newKey.trim() && !sameProxy(url) && !isLocal(url) : !newKey.trim() && !chosen && (source === 'custom' ? keys.length > 0 : source !== 'pollinations')) { setErr(keys.length && !proxied ? t('请选择这个地址的密钥，或者填一把新的') : t('请填写密钥')); return; }
    setErr(''); setSending(true);
    const d: Draft = { source, url, keyId: chosen?.id ?? '', newKey, fresh, model: source === 'custom' && model.trim() ? model : undefined };
    try { await connect(d); apiView.value = 'home'; } catch (e) { console.warn('[RedBird] could not connect', e); setErr(nativeError() || t('没有连接：密钥没有设置成功。请再试一次。')); } finally { setSending(false); }
  };

  return (
    <div class="rbt-api-card">
      <Row k={t('来源')}><Select title={t('来源')} value={source} onChange={changeSource} options={sourceOptions().map((o) => ({ ...o, sub: o.value === 'custom' ? t('中转 API、自己电脑上的模型，一般选这个') : undefined }))} />
        {source === 'custom' && <small class="rbt-api-note">{t('中转 API、自己电脑上的模型，一般选这个')}</small>}</Row>
      {own ? <p class="rbt-api-none">{t('在下面填写')}</p> : <>
        <Row k={t('地址')}>
          {sitesOf(source) ? <Select title={t('地址')} value={url} onChange={setUrl} options={Object.values(sitesOf(source).urls).map((u) => ({ value: u, label: u }))} />
            : <TextInput type="url" inputMode="url" autocomplete="off" spellcheck={false} aria-label={t('地址')} value={url} readOnly={!canEditUrl(source)} placeholder={official ?? t('例如 https://api.example.com/v1')} onInput={(e) => changeUrl(e.currentTarget.value)} />}
          {proxied && <small class="rbt-api-note">{t('已改成别的地址。')}<LinkBtn onClick={() => { setUrl(official); setKeyId(activeKey(source)); }}>{t('恢复官方地址')}</LinkBtn></small>}
        </Row>
        <Row k={t('密钥')} end={keys.length && !proxied ? <Btn onClick={() => manageKeys(source)}>{t('管理')}</Btn> : undefined}>
          {keys.length && !proxied ? <KeyPick keys={keys} keyId={keyId} newKey={newKey} onPick={(id) => { setErr(''); setKeyId(id); setNewKey(''); }} onNew={(v) => { setErr(''); setNewKey(v); setKeyId(''); }} />
            : <TextInput autocomplete="off" spellcheck={false} aria-label={t('密钥')} value={newKey} placeholder={proxied && sameProxy(url) ? t('已填写，留空则不变') : t('粘贴密钥')} onInput={(e) => { setErr(''); setNewKey(e.currentTarget.value); }} />}
          {moved && !fresh && !proxied && keys.length > 0 && !chosen && !newKey && <small class="rbt-api-note">{t('地址换了，请选择对应的密钥')}</small>}
        </Row>
        {dirty ? source === 'custom' && <Row k={t('模型')}><TextInput autocomplete="off" spellcheck={false} aria-label={t('模型')} value={model} placeholder={t('连接后可以选，也可以直接填写')} onInput={(e) => setModelName(e.currentTarget.value)} /></Row>
          : <Row k={t('模型')}><ModelPick /></Row>}
        {err && <p class="rbt-api-st bad" role="alert"><i class="fa-solid fa-circle-exclamation" aria-hidden="true" />{err}</p>}
        <div class="rbt-api-acts">
          <Btn kind="primary" disabled={sending || connecting.value} onClick={() => void go()}>{sending || connecting.value ? t('正在连接') : t('连接')}</Btn>
          {!dirty && apiConnected() && <Btn title={t('会产生一次请求，可能收费')} onClick={testMessage}>{t('发送测试消息')}</Btn>}
          {!dirty && apiConnected() && <small class="rbt-api-note">{t('会产生一次请求，可能收费')}</small>}
        </div>
      </>}
    </div>
  );
}

function KeyPick({ keys, keyId, newKey, onPick, onNew }: { keys: ReturnType<typeof keysOf>; keyId: string; newKey: string; onPick: (id: string) => void; onNew: (v: string) => void }) {
  const [typing, setTyping] = useState(false);
  if (typing) return <div class="rbt-api-typed"><TextInput autocomplete="off" spellcheck={false} aria-label={t('密钥')} value={newKey} placeholder={t('粘贴密钥')} onInput={(e) => onNew(e.currentTarget.value)} />
    <Btn onClick={() => { setTyping(false); onPick(''); }}>{t('选择已保存的密钥')}</Btn></div>;
  return <Select title={t('密钥')} value={keyId} placeholder={t('选择密钥')} onChange={(v) => { if (v === '+') { setTyping(true); onNew(''); } else onPick(v); }}
    options={[...keys.map((k) => ({ value: k.id, label: `${k.label || t('未命名')}${k.tail ? ` · ${t('尾号 {tail}', { tail: k.tail })}` : ''}` })), { value: '+', label: t('填一把新的密钥') }]} />;
}

/** 高级：名字和现在的值都列出来。改的都是酒馆自己的控件 */
function Advanced() {
  followSt();
  const [open, setOpen] = useState(false);
  const post = document.getElementById('custom_prompt_post_processing') as HTMLSelectElement | null;
  const auto = document.getElementById('auto-connect-checkbox') as HTMLInputElement | null;
  const bind = document.getElementById('bind_preset_to_connection') as HTMLInputElement | null;
  const extra = document.getElementById('customize_additional_parameters');
  const own = ownForm(sourceNow());
  const n = Number(/\d+/.exec(extra?.querySelector('.additional_parameters_count')?.textContent ?? '')?.[0] ?? 0);
  const chat = ctx().mainApi === 'openai' && !own;
  const usable = (el: HTMLElement | null) => !!el && el.style.display !== 'none' && !el.classList.contains('displayNone') && !el.closest('[style*="display: none"]:not(#rm_api_block)');
  const click = (el: HTMLInputElement) => { el.click(); bump(); };
  return (
    <div class="rbt-api-card rbt-api-adv">
      <h3>{t('高级')}</h3>
      {chat && post && <>
        <FoldHead level="row" title={t('提示词后处理')} value={post.selectedOptions[0]?.textContent?.trim()} open={open} onToggle={() => setOpen(!open)} />
        {open && <div class="rbt-api-in"><Select title={t('提示词后处理')} value={post.value} options={[...post.options].map((o) => ({ value: o.value, label: o.textContent?.trim() ?? o.value }))}
          onChange={(v) => { window.jQuery?.(post).val(v).trigger('change'); bump(); }} /><small class="rbt-api-note">{t('发送前把消息整理成 API 接受的格式。API 报消息格式错误时再改。')}</small></div>}
      </>}
      {chat && extra && usable(extra) && <button type="button" class="rbt-api-go" onClick={() => extra.click()}><span>{t('附加参数')}</span><small>{n ? t('{n} 项', { n }) : t('无')}</small><i class="fa-solid fa-chevron-right" aria-hidden="true" /></button>}
      {bind && ctx().mainApi === 'openai' && <CheckRow label={t('换预设时，API 和模型也跟着换')} detail={t('关闭后，换预设不会改变这里的连接')} checked={bind.checked} onChange={() => click(bind)} />}
      {auto && <CheckRow label={t('打开酒馆时自动连接')} checked={auto.checked} onChange={() => click(auto)} />}
      {!own && <FoldHead level="row" title={t('这个来源的全部选项')} sub={moreOpen.value ? undefined : t('酒馆原来的表单')} open={moreOpen.value} onToggle={() => { moreOpen.value = !moreOpen.value; }} />}
    </div>
  );
}

function SavedCard() {
  followSt();
  const sel = selectedProfile();
  if (!profilesOn()) return null;
  return (
    <div class="rbt-api-card">
      <h3>{sel ? t('配置「{name}」', { name: sel.p.name }) : t('配置')}</h3>
      {!!sel?.diff.length && <small class="rbt-api-note">{t('上面的设置和存着的不一样。')}</small>}
      <small class="rbt-api-note">{!sel ? t('存下来，以后可以直接换回来。') : overwrites(sel.p)}</small>
      <div class="rbt-api-acts">
        {sel && <><Btn onClick={() => profileAct('update')}>{t('更新配置')}</Btn><Btn onClick={() => void reload(sel.p)}>{t('换回配置')}</Btn></>}
        <Btn onClick={() => profileAct('create')}>{sel ? t('另存为新配置') : t('保存为配置')}</Btn>
      </div>
    </div>
  );
}

export function ApiPage() {
  followSt();
  const first = firstUse();
  const v = apiView.value;
  if (v === 'home' && !first) return <div class="rbt-api"><Current /><Others /></div>;
  const fresh = first || v === 'new';
  const sel = selectedProfile();
  const unsaved = v === 'new' && !first && (!sel || sel.p.gone || sel.diff.length > 0) && apiConnected() && profilesOn();
  return (
    <div class="rbt-api">
      {!(first && v === 'home') && <Btn kind="quiet" class="rbt-api-back" onClick={() => { apiView.value = 'home'; }}><i class="fa-solid fa-chevron-left" aria-hidden="true" /> API</Btn>}
      <div class="rbt-api-head"><h2>{first ? t('连接一个 AI 模型') : v === 'new' ? t('新建连接') : t('连接设置')}</h2>
        <p>{first ? t('酒馆自己不带模型，连接以后才能聊天。') : v !== 'new' ? t('修改来源、地址或密钥后，点「连接」才会生效。')
          : unsaved ? t('连接后，聊天会使用这个新连接。当前连接还没有保存，想换回来要重新填写。') : sel ? t('连接后，聊天会使用这个新连接。「{name}」已保存，随时可以换回。', { name: sel.p.name }) : t('连接后，聊天会使用这个新连接。')}</p>
        {unsaved && <div class="rbt-api-acts"><Btn onClick={() => profileAct(sel ? 'update' : 'create')}>{sel ? t('更新配置「{name}」', { name: sel.p.name }) : t('先保存当前连接')}</Btn></div>}
      </div>
      <Form key={v + String(first)} fresh={fresh} />
      {!fresh && !drafting.value && <><SavedCard /><Advanced /></>}
    </div>
  );
}
