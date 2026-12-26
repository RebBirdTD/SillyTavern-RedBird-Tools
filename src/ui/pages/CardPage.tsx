/**
 * 角色档案：一张卡用的全部东西，每一项写现在用的是什么、谁在用（全局 / 本卡专用 / …），点了在原地改。
 * 顺序：卡面 → 需要注意 → 世界书 → 预设和模型 → 人设 → 正则 → 脚本 → 插件 → 美化 → 改回全局。
 * 规则见 dev/角色档案重做-spec.md；本卡专用的读写在 tools/env/setup.ts。
 */
import { mayRevertCard } from '../../preset/leave';
import { LOOK_NAME } from '../copy';
import { signal } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import { APP_NAME, confirmBox, confirmText, ctx, currentCharacter, toast } from '../../st/st';
import { panelOpen } from '../Panel';
import { bgFiles, chatUploads, currentChatBg, CUSTOM_BG, AVATAR_BG, loadBgFiles, lockedFile, setChatBg, uploadChatBg } from '../../look/chatBg';
import { apiLabel, archiveTarget, archiveVersion, cardInfo, checkWorld, ensureFullCharacter, findChar, importCardWorld, presetApi, setCardTheme, thumbnailUrl, updateCardBook, worldNames, type CardInfo } from '../../tools/cards/cards';
import { globalValue, liveValue, overriddenKeys, profileOf, regexName, revertCard } from '../../tools/env/setup';
import { modelLabel, sameModel, type ModelChoice } from '../../tools/model';
import { entriesText } from '../../tools/worldCounts';
import type { BookDiff } from '../../core/cards';
import { cardIssues, LEVEL_ICON, statusTick } from '../../shell/EnvStatus';
import { Empty } from '../common';
import { countScripts, currentGroups, setGroupAllowed, thInstalled, thTick, cardGroup } from '../../tools/scripts/th';
import { AllowRow, NodeRows } from './ScriptsPage';
import { EditButton, openRegexManager, openScriptManager } from './GlobalPage';
import { boundPersonas, CardHeader, DiffList, ExtSection, openWorldInST, personaTick, SourceSection, unlinkCardPersonas, withCardOpen } from './parts';
import { ListRow, RowIcon } from '../ListRow';
import { openOrbs, orbsReady } from '../../orbs';
import { FoldSection, GroupHead, GroupIssue, UseRow, MenuAct, MenuFoot, MenuOpt, PanelBtn, PickRow, Pill, PersonaSetupSection, PresetModelSection, RegexSetupSection, WorldSetupSection, type Opt } from './setupParts';
import { currentStTheme, loadThemes, lookOn, lookShown, LOOKS, stThemes, themesLoading } from '../../look/look';
import { appliedCardTheme, cardLookTick, cardThemeOf, globalLookLabel, lookLabel, RBT_LOOK } from '../../look/cardLook';
import { closeSheet, GLOBAL_TAB_LABELS, openDetail, openGlobal, openView, shellActive } from '../views';
import { extStatus, installedExtensions, requiredExtensions } from '../../tools/cards/cards';
import { t } from '../../i18n/i18n';
import { Btn, btnClass } from '../Btn';
import { openMask } from './Looks';

// ------------------------------------------------------------ 卡面 ---

/** 卡名下面一行「作者说明和链接」，点了在原地展开（里面能加链接、写说明）。 */
function AboutRow({ info }: { info: CardInfo }) {
  const [open, setOpen] = useState(false);
  const links = (info.record?.links?.length ?? 0) + info.contacts.length + (info.autoSource ? 1 : 0);
  return (
    <>
      <button type="button" class="rbt-about-row" aria-expanded={open} onClick={() => setOpen(!open)}>
        <i class="fa-solid fa-circle-info" aria-hidden="true" />
        <span class="rbt-about-t">{t('作者说明和链接')}{links > 0 && <small>{t('{n} 个链接', { n: links })}</small>}</span>
        <i class={`fa-solid ${open ? 'fa-chevron-up' : 'fa-chevron-down'} rbt-pick-ar`} aria-hidden="true" />
      </button>
      {open && <div class="rbt-about-body"><SourceSection info={info} bare /></div>}
    </>
  );
}

function AttentionBox({ char }: { char: unknown }) {
  void statusTick.value;
  const [busy, setBusy] = useState(false);
  const issues = cardIssues(char);
  if (!issues.length) return null;
  return (
    <div class="rbt-attn">
      <div class="rbt-attn-title">{t('{n} 项需要注意', { n: issues.length })}</div>
      {issues.map(({ section, line }, i) => (
        <div key={i} class="rbt-attn-line">
          <i class={`fa-solid ${LEVEL_ICON.warn}`} />
          <span class="rbt-attn-text"><small>{section}</small> {line.text}{line.detail && <small class="rbt-muted"> · {line.detail}</small>}</span>
          {line.edit && <EditButton title={t('编辑')} onClick={line.edit} />}
          {line.action && (
            <Btn small disabled={busy} onClick={async () => {
              setBusy(true);
              try { await line.action!.run(); } finally { setBusy(false); statusTick.value++; archiveVersion.value++; }
            }}>{line.action.label}</Btn>
          )}
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------- 世界书 ---

/** 卡自带的那本：没有方框（和这张卡聊天时一直用）；没导入、找不到、和卡里不一样时给按钮。 */
function CardBook({ info }: { info: CardInfo }) {
  const [diff, setDiff] = useState<BookDiff | null | 'loading'>('loading');
  const [busy, setBusy] = useState(false);
  const w = info.world;
  useEffect(() => {
    let alive = true;
    setDiff('loading');
    checkWorld(info).then((d) => { if (alive) setDiff(d); }).catch(() => { if (alive) setDiff(null); });
    return () => { alive = false; };
  }, [info.avatar, w.name, w.state, archiveVersion.value]);
  if (w.state === 'none') return null;
  const run = async (f: () => Promise<unknown>) => { setBusy(true); try { await f(); } finally { setBusy(false); archiveVersion.value++; } };
  const d = diff !== 'loading' ? diff : null;
  // 用词：「角色卡版本」= 卡里自带的世界书；「当前版本」= 世界书面板里那本现在的内容
  const book = w.state === 'ok' ? w.name : w.importName;
  const overwrite = async () => {
    const total = d ? d.card : w.embedded;
    const v = { book, card: info.name, n: total ?? 0, m: d?.onlyWorld.length ?? 0 };
    const body = total === null || total === undefined ? t('世界书「{book}」将换成角色卡「{card}」的版本。', v)
      : v.m ? t('世界书「{book}」将换成角色卡「{card}」的版本（{n} 条）。当前版本里的 {m} 条将被移除。', v)
        : t('世界书「{book}」将换成角色卡「{card}」的版本（{n} 条）。', v);
    if (!await confirmBox(t('用角色卡版本覆盖当前世界书？'), body, t('当前版本将自动备份。'), t('确认覆盖'))) return;
    await run(() => importCardWorld(info.avatar, { overwrite: true }));
  };
  const update = async () => {
    if (!await confirmBox(t('用当前世界书更新角色卡？'), d ? t('角色卡「{card}」将绑定当前世界书版本（{n} 条）。', { card: info.name, n: d.world }) : t('角色卡「{card}」将绑定当前世界书版本。', { card: info.name }), t('以后导出或分享角色卡时，将附带此版本，而非作者原版。原版本会自动备份。'), t('确认更新'))) return;
    await run(() => updateCardBook(info.avatar));
  };
  const taken = worldNames().includes(w.importName);
  const differs = w.state === 'ok' && !!d && (d.onlyCard.length > 0 || d.onlyWorld.length > 0);
  return (
    <>
      {w.state === 'ok' && <UseRow name={w.name} on sub={entriesText(w.name) ?? (w.embedded !== null ? t('{n} 条@@条目', { n: w.embedded }) : undefined)} onEdit={() => openWorldInST(w.name)} />}
      {w.state === 'missing' && <UseRow name={w.name} on={false} sub={t('卡上绑了这本，但它已经不在了')} />}
      {w.state === 'unbound' && <UseRow name={w.importName} on={false} sub={w.embedded !== null ? t('卡里自带的还没导入 · {n} 条', { n: w.embedded }) : t('卡里自带的还没导入')} />}
      {(w.state === 'missing' || w.state === 'unbound') && w.embedded !== null && (
        <div class="rbt-pick-hint">
          {taken
            ? <>{t('已有一本同名世界书「{name}」，所以没有自动导入。', { name: w.importName })} <Btn small disabled={busy} onClick={overwrite}>{t('用角色卡版本覆盖当前世界书')}</Btn></>
            : <Btn kind="primary" small disabled={busy} onClick={() => run(() => importCardWorld(info.avatar))}>{busy ? t('正在导入…') : t('导入')}</Btn>}
        </div>
      )}
      {differs && d && (
        <div class="rbt-warn rbt-book-diff">
          <div class="rbt-book-diff-t"><i class="fa-solid fa-book-open" aria-hidden="true" /> {t('世界书版本不一致')}</div>
          <div>{t('角色卡「{name}」自带的世界书与当前版本不同。', { name: info.name })}</div>
          <div class="rbt-book-diff-tbl">
            <small>{t('世界书')} · {w.name}</small>
            <div><span>{t('角色卡版本')}</span><b>{t('{n} 条@@条目', { n: d.card })}</b></div>
            <div><span>{t('当前版本')}</span><b>{t('{n} 条@@条目', { n: d.world })}</b></div>
            <small>{t('其中 {n} 条相同', { n: d.same })}</small>
          </div>
          <DiffList title={t('只在角色卡版本里')} entries={d.onlyCard} />
          <DiffList title={t('只在当前版本里')} entries={d.onlyWorld} />
          <div class="rbt-book-diff-btns">
            <Btn small disabled={busy} onClick={overwrite}>{t('用角色卡版本覆盖当前世界书')}</Btn>
            <Btn small disabled={busy} onClick={update}>{t('用当前世界书更新角色卡')}</Btn>
          </div>
        </div>
      )}
    </>
  );
}

// ----------------------------------------------------------- 脚本 ---

function ScriptsSetupSection({ info }: { info: CardInfo }) {
  void thTick.value;
  if (!thInstalled()) {
    return info.scripts.total > 0 ? <FoldSection title={t('脚本')} summary={t('{n} 个 · 要先装酒馆助手', { n: info.scripts.total })} tone="warn">
      <div class="rbt-pick-hint">{t('这张卡的脚本要用酒馆助手运行。')} <a class={btnClass({ small: true })} href="https://github.com/N0VI028/JS-Slash-Runner" target="_blank" rel="noopener noreferrer">{t('怎么装酒馆助手 ↗')}</a></div>
    </FoldSection> : null;
  }
  const g = cardGroup(info.avatar);
  const others = info.isCurrent ? currentGroups().filter((x) => x.kind !== 'character' && countScripts(x.nodes) > 0) : [];
  const own = g ? countScripts(g.nodes) : 0;
  const total = own + others.reduce((n, x) => n + countScripts(x.nodes), 0);
  const summary = !total ? t('没有') : own && g && !g.allowed ? t('{n} 个 · 没允许运行', { n: own }) : t('{n} 个@@脚本', { n: total });
  return (
    <FoldSection title={t('脚本')} summary={summary} tone={!total ? 'dim' : own && g && !g.allowed ? 'warn' : undefined}
      action={info.isCurrent ? <PanelBtn label={t('脚本面板')} onClick={openScriptManager} /> : undefined}>
      {total > 0 && <>
        {g && own > 0 && <div class="rbt-use-group">
          <AllowRow g={g} />
          <GroupHead title={t('角色卡里的')} count={t('{n} 个@@脚本', { n: own })} />
          {!g.editable && <small class="rbt-muted">{t('打开这张角色卡后，可开关单个脚本。')}</small>}
          <NodeRows g={g} />
        </div>}
        {others.map((x) => {
          const count = t('{n} 个@@脚本', { n: countScripts(x.nodes) });
          return (
            <div key={x.kind} class="rbt-use-group">
              {x.kind === 'global' ? <GroupHead title={t('全局')} count={count} note={t('所有卡共用')} /> : <GroupHead title={t('预设「{name}」里的', { name: x.label })} count={count} note={t('改了会存进预设')} />}
              {!x.allowed && <GroupIssue text={t('没允许运行')} button={t('允许运行')} label={x.kind === 'global' ? t('允许全局脚本运行') : t('允许这个预设的脚本运行')} onClick={() => { void setGroupAllowed(x, true); }} />}
              <NodeRows g={x} />
            </div>
          );
        })}
        {/* 先关上两个工具箱：它们会盖住悬浮球，看不到也点不到 */}
        {orbsReady.value && <div class="rbt-use-group"><ListRow lead={<RowIcon icon="fa-circle-dot" />} name={t('悬浮球收纳')} onClick={() => { panelOpen.value = false; closeSheet(); openOrbs(); }} /></div>}
      </>}
    </FoldSection>
  );
}

// ----------------------------------------------------------- 插件 ---

function PluginsSetupSection({ info }: { info: CardInfo }) {
  const installed = installedExtensions();
  const list = requiredExtensions(info).map((r) => extStatus(r.req, installed));
  const bad = list.filter((s) => s.status !== 'enabled');
  const missing = bad.filter((s) => s.status === 'missing').length;
  if (!list.length) return null;
  const summary = !list.length ? t('没有') : missing ? t('{n} 个没装', { n: missing }) : bad.length ? t('{n} 个没启用', { n: bad.length }) : list.length === 1 ? t('{name}已启用', { name: list[0].match?.name ?? '' }) : t('都启用了');
  return (
    <FoldSection title={t('扩展')} summary={summary} tone={!list.length ? 'dim' : bad.length ? 'warn' : 'ok'} action={<PanelBtn label={t('扩展面板')} onClick={() => openGlobal('plugins')} />}>
      <ExtSection info={info} bare />
    </FoldSection>
  );
}

// ----------------------------------------------------------- 美化 ---

/** 从「全局工具箱 › 美化」来换这个聊天的背景图：打开现在这张卡的档案，展开「美化」 */
const wantLook = signal(false);
export function openChatBg(): void { archiveTarget.value = null; wantLook.value = true; openView('card'); }

function LookSetupSection({ info }: { info: CardInfo }) {
  void cardLookTick.value;
  void archiveVersion.value;
  useEffect(() => { if (!stThemes.value.length && !themesLoading.value) void loadThemes(); }, []);
  const [open, setOpen] = useState(false);
  const names = stThemes.value.map((t) => t.name);
  const own = cardThemeOf(info.avatar);
  const global = globalLookLabel();
  const shown = info.isCurrent && appliedCardTheme.value ? lookLabel(appliedCardTheme.value) : own ? lookLabel(own) : global;
  // 现在显示的这套是酒馆里的美化（不是红鸟自带的）：菜单里给一个去它详情的入口，看作者和链接
  useEffect(() => { wantLook.value = false; }, [wantLook.value]);
  const shownRaw = info.isCurrent && appliedCardTheme.value ? appliedCardTheme.value : own ?? (lookOn.value ? RBT_LOOK : currentStTheme());
  const shownTheme = shownRaw && !shownRaw.startsWith(RBT_LOOK) && names.includes(shownRaw) ? shownRaw : '';
  const pick = (v: string | null) => { setOpen(false); setCardTheme(info.avatar, info.name, v); };
  const goAll = () => { openGlobal('looks'); if (own && names.includes(own)) openDetail({ kind: 'theme', name: own }, GLOBAL_TAB_LABELS.looks); };
  const gone = own && !own.startsWith(RBT_LOOK) && names.length > 0 && !names.includes(own);
  const options: Opt[] = [
    ...LOOKS.map((l) => ({ key: `${RBT_LOOK}${l.id}`, title: `${LOOK_NAME} · ${l.label}`, sub: l.desc, selected: own === `${RBT_LOOK}${l.id}`, onPick: () => pick(`${RBT_LOOK}${l.id}`) })),
    ...(gone ? [{ key: own!, title: own!, sub: t('已经删掉了，现在用全局的'), selected: true, onPick: () => setOpen(false) }] : []),
    ...names.map((n) => ({ key: n, title: n, selected: own === n, onPick: () => pick(n) })),
  ];
  return (
    <FoldSection title={t('美化')} summary={shown} defaultOpen want={wantLook.value} action={<PanelBtn label={t('美化库')} onClick={goAll} />}>
      <PickRow k={t('美化')} value={shown} pill={<Pill kind={own ? 'card' : 'global'} img={thumbnailUrl(info.avatar)} />} open={open} onToggle={() => setOpen(!open)} onClose={() => setOpen(false)}
        top={<MenuOpt title={t('全局')} sub={t('和其他卡一样：{name}', { name: global })} selected={!own} onPick={() => pick(null)} />}
        head={t('绑定到「{name}」', { name: info.name })} options={options}
        bottom={<>
          {shownTheme && <MenuFoot inside label={t('「{name}」的详情', { name: shownTheme })} onClick={() => { setOpen(false); openGlobal('looks'); openDetail({ kind: 'theme', name: shownTheme }, GLOBAL_TAB_LABELS.looks); }} />}
          <MenuFoot label={t('美化库')} onClick={() => { setOpen(false); goAll(); }} />
        </>} />
      {info.isCurrent && ctx().getCurrentChatId?.() && <ChatBgRow />}
    </FoldSection>
  );
}

/** 上传的图的文件名里带着时间（卡名_2026-11-28@14h05m12s）：写成「上传的图 11/28 14:05」 */
function uploadTitle(path: string): string {
  const m = path.match(/(\d{4})-(\d{1,2})-(\d{1,2})@(\d{1,2})h(\d{1,2})m/);
  return m ? t('上传的图 {time}', { time: `${Number(m[2])}/${Number(m[3])} ${m[4].padStart(2, '0')}:${m[5].padStart(2, '0')}` }) : t('上传的图');
}

/**
 * 这个存档的背景（酒馆的「锁定到这个聊天」）：选一张只给这个存档用，「跟着全局背景」就解开。
 * 菜单里每张带缩略图，最上面能「上传图片…」（只给这个存档用）。下面一个「用卡图」按钮，一点就换上。
 */
function ChatBgRow() {
  const bg = currentChatBg();
  const locked = lockedFile();
  const files = bgFiles.value;
  const uploads = chatUploads();
  useEffect(() => { void loadBgFiles(); }, []);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const name = (f: string) => f.replace(/\.[^.]+$/, '');
  const isUpload = locked.startsWith('user/images/');
  const label = locked === AVATAR_BG ? t('用卡图') : locked === CUSTOM_BG || isUpload ? t('这个存档自己上传的图') : locked ? name(locked) : t('跟着全局背景');
  const pick = async (v: string | null) => { setOpen(false); setBusy(true); try { await setChatBg(v); } finally { setBusy(false); } };
  const opt = (v: string, t: string, lead?: string): Opt => ({ key: v, title: t, lead, wideLead: true, selected: locked === v, onPick: () => { void pick(v); } });
  const avatar = String(currentCharacter()?.avatar ?? 'none');
  const hasAvatar = avatar !== 'none';
  const bgThumb = (f: string) => ctx().getThumbnailUrl?.('bg', f) ?? `backgrounds/${encodeURIComponent(f)}`;
  const options: Opt[] = [
    ...(hasAvatar ? [opt(AVATAR_BG, t('用卡图'), thumbnailUrl(avatar))] : []),
    ...uploads.map((p) => opt(p, uploadTitle(p), p)),
    ...(isUpload && !uploads.includes(locked) ? [opt(locked, t('这个存档自己上传的图'), locked)] : []),
    ...(locked === CUSTOM_BG ? [opt(CUSTOM_BG, t('这个存档自己上传的图'))] : []),
    ...(locked && locked !== CUSTOM_BG && locked !== AVATAR_BG && !isUpload && !files.includes(locked) ? [opt(locked, name(locked))] : []),
    ...files.map((f) => opt(f, name(f), bgThumb(f))),
  ];
  const upload = async (file: File | undefined) => {
    if (!file) return;
    setOpen(false);
    setBusy(true);
    try { await uploadChatBg(file); } catch (e) { toast('error', t('没能上传背景。请再试一次。（{msg}）', { msg: (e as Error).message })); } finally { setBusy(false); }
  };
  return (
    <div class="rbt-bg-row">
      <PickRow k={t('背景')} value={label} pill={<Pill kind={locked ? 'chat' : 'global'} />} thumb={bg.thumb || undefined} busy={busy} open={open} onToggle={() => setOpen(!open)} onClose={() => setOpen(false)}
        top={<>
          <MenuOpt title={t('跟着全局背景')} selected={!locked} onPick={() => { void pick(null); }} />
          {/* 背景库可能有几十张，放最上面不用往下翻 */}
          <MenuAct icon="fa-upload" title={t('上传图片')} next onPick={() => fileRef.current?.click()} />
        </>}
        head={t('只给这个存档用')} options={options}
        bottom={lookShown() && <MenuFoot inside label={t('背景图遮罩')} onClick={() => { setOpen(false); openMask(); }} />} />
      {hasAvatar && locked !== AVATAR_BG && (
        <div class="rbt-bg-quick">
          <Btn small disabled={busy} onClick={() => { void pick(AVATAR_BG); }}>
            <img src={thumbnailUrl(avatar)} alt="" />{t('用卡图')}
          </Btn>
        </div>
      )}
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { const i = e.currentTarget as HTMLInputElement; void upload(i.files?.[0]); i.value = ''; }} />
    </div>
  );
}

// ------------------------------------------------------- 改回全局 ---

/** 这张卡和全局不一样的项（给「改回全局」列出来）：[名字, 现在, 改回后]。 */
function differences(info: CardInfo): [string, string, string, string][] {
  const p = profileOf(info.avatar);
  const lines: [string, string, string, string][] = [];
  const show = (key: string, v: unknown) => (key === 'model' ? (v ? modelLabel(v as ModelChoice) : '—') : key.startsWith('w:') || key.startsWith('r:') ? (v ? t('启用') : t('停用')) : String(v ?? '—'));
  for (const k of overriddenKeys(p)) {
    if (k.startsWith('r:') && liveValue(k) === undefined) continue; // 正则已经删掉了
    if (k.startsWith('w:') && worldNames().length && !worldNames().includes(k.slice(2))) continue; // 世界书已经删掉了
    const name = k === 'preset' ? (p?.preset?.api !== presetApi() ? t('预设（「{api}」的）', { api: apiLabel(p?.preset?.api ?? '') }) : t('预设')) : k === 'model' ? t('模型') : k.startsWith('w:') ? t('世界书「{name}」', { name: k.slice(2) }) : t('正则「{name}」', { name: regexName(k.slice(2)) });
    const now = k === 'preset' ? p?.preset?.name : k === 'model' ? p?.model : k.startsWith('w:') ? p?.worlds?.[k.slice(2)] : p?.regex?.[k.slice(2)];
    // 全局是什么不一定知道（升级前留下来的就是这张卡的）：一样的也列出来，写「全局也是它」
    const g = globalValue(k);
    const same = k === 'model' ? sameModel(now as ModelChoice, g as ModelChoice) : now === g;
    lines.push([k, name, show(k, now), same ? t('全局也是它') : t('全局：{v}', { v: show(k, g) })]);
  }
  const persona = boundPersonas(info.avatar);
  const def = String(ctx().powerUserSettings?.default_persona ?? '');
  const pname = (id: string) => (ctx().powerUserSettings?.personas ?? {})[id] || id;
  if (persona.length) lines.push(['persona', t('人设'), persona.map(pname).join(t('、')), t('全局：{v}', { v: def ? pname(def) : t('酒馆里还没设默认人设') })]);
  const theme = cardThemeOf(info.avatar);
  if (theme) lines.push(['theme', t('美化'), lookLabel(theme), t('全局：{v}', { v: globalLookLabel() })]);
  return lines;
}

function RevertRow({ info }: { info: CardInfo }) {
  void archiveVersion.value;
  void personaTick.value;
  const [busy, setBusy] = useState(false);
  const lines = differences(info);
  if (!lines.length) return null;
  const go = async () => {
    const text = `${lines.map(([, n, a, b]) => t('{name}：{now}（{global}）', { name: n, now: a, global: b })).join('\n')}\n\n${t('角色卡里的世界书、正则、脚本不变；这个存档的背景不变。')}`;
    if (!await confirmText(t('这张卡改用全局设置？'), text, t('改用全局')) || !await mayRevertCard(info.avatar)) return;
    setBusy(true);
    try {
      const theme = cardThemeOf(info.avatar);
      const undo = await revertCard(info.avatar);
      const relink = await unlinkCardPersonas(info.avatar);
      if (theme) setCardTheme(info.avatar, info.name, null);
      toast('success', t('已改回全局：{list}。点这里撤销。', { list: lines.map(([, n]) => n).join(t('、')) }), APP_NAME, {
        timeOut: 9000,
        onclick: async () => {
          await undo();
          await relink();
          if (theme) setCardTheme(info.avatar, info.name, theme);
          archiveVersion.value++;
        },
      });
    } finally { setBusy(false); archiveVersion.value++; personaTick.value++; }
  };
  return (
    <div class="rbt-revert">
      <div class="rbt-revert-t">{t('这张卡有 {n} 项自己的设置', { n: lines.length })}</div>
      <ul class="rbt-revert-list">
        {lines.map(([k, n, a, b]) => <li key={k}><span class="rbt-revert-k">{t('{name}：', { name: n })}</span>{a}<small>{b}</small></li>)}
      </ul>
      <Btn small disabled={busy} onClick={go}><i class="fa-solid fa-rotate-left" aria-hidden="true" /> {t('全部改回全局')}</Btn>
    </div>
  );
}

/** 页面最下面：每种标签是什么意思（收起的小说明）。 */
function TagHelp({ info }: { info: CardInfo }) {
  const [open, setOpen] = useState(false);
  return (
    <section class="rbt-card-section rbt-setup rbt-help">
      <button type="button" class="rbt-about-row rbt-help-row" aria-expanded={open} onClick={() => setOpen(!open)}>
        <i class="fa-regular fa-circle-question" aria-hidden="true" />
        <span class="rbt-about-t">{t('这些标签是什么意思')}</span>
        <i class={`fa-solid ${open ? 'fa-chevron-up' : 'fa-chevron-down'} rbt-pick-ar`} aria-hidden="true" />
      </button>
      {open && (
        <ul class="rbt-help-list">
          <li><Pill kind="global" /><span>{t('所有卡都用。在酒馆自己的面板（预设设置、API 设置等）里改的，改的就是全局。')}</span></li>
          <li><Pill kind="card" img={thumbnailUrl(info.avatar)} /><span>{t('只这张卡用。在这一页里改的，会自动绑定到这张卡，以后进这张卡都用它。')}</span></li>
          <li><Pill kind="chat" /><span>{t('只有现在这段聊天用，比如锁在这段聊天上的背景、人设。')}</span></li>
          <li><Pill kind="preset" /><span>{t('用这个预设时才用，比如预设绑定的模型。')}</span></li>
          <li><span>{t('想让这张卡全部回到全局，点「全部改回全局」。想让所有卡都用这张卡的某一项，在那一项的选择框里点「让所有卡都用」。')}</span></li>
        </ul>
      )}
    </section>
  );
}

// ------------------------------------------------------------- 页面 ---

/** `avatar`: show this card (a detail inside 全局工具箱); otherwise the dock's current / picked card. */
export function CardPage({ avatar: forced, embedded }: { avatar?: string; embedded?: boolean } = {}) {
  void archiveVersion.value;
  void statusTick.value;
  const cur = currentCharacter();
  const avatar = forced ?? archiveTarget.value ?? cur?.avatar;
  useEffect(() => { if (avatar) void ensureFullCharacter(avatar); }, [avatar]);
  const f = avatar ? findChar(avatar) : null;
  if (!f) {
    if (ctx().groupId) return <Empty>{t('群聊没有角色档案，打开一张单人卡再来看。')}</Empty>;
    return (
      <Empty>
        <p>{t('先打开一张角色卡，这里会显示它的档案。')}</p>
        <div class="rbt-empty-actions">
          <Btn onClick={() => {
            panelOpen.value = false;
            // 原版界面没有角色首页：打开酒馆的角色列表
            if (!shellActive.value) {
              const icon = document.getElementById('rightNavDrawerIcon');
              if (icon?.classList.contains('closedIcon')) icon.click();
              document.getElementById('rm_button_characters')?.click();
              return;
            }
            // 回到首页（关掉现在的聊天），收起工具箱，首页就是角色库
            (document.querySelector('#option_close_chat') as HTMLElement | null)?.click();
          }}>{shellActive.value ? t('去首页选卡') : t('打开角色列表')}</Btn>
        </div>
      </Empty>
    );
  }
  const info = cardInfo(f.char);
  return (
    <div class="rbt-page rbt-card-page">
      <section class="rbt-card-section rbt-card-hero">
        <CardHeader info={info} embedded={embedded} />
        {/* 按卡分开：换了角色，写到一半的说明不能存到新的卡上 */}<AboutRow key={info.avatar} info={info} />
      </section>
      {info.isCurrent && <AttentionBox char={f.char} />}
      {!info.isCurrent && <p class="rbt-muted rbt-other-note">{t('进这张卡时用这些。在这里改的只给这张卡用。')}</p>}
      <WorldSetupSection info={info} openWorld={openWorldInST} cardBook={<CardBook info={info} />} />
      <PresetModelSection info={info} />
      <PersonaSetupSection info={info} />
      <LookSetupSection info={info} />
      <RegexSetupSection info={info} openScoped={() => { void withCardOpen(info, () => openRegexManager('scoped')); }} />
      <ScriptsSetupSection info={info} />
      <PluginsSetupSection info={info} />
      <RevertRow info={info} />
      <TagHelp info={info} />
    </div>
  );
}
