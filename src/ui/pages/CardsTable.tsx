/**
 * 全局工具箱 › 角色：一张表看完每张卡「换到这张卡时」会换成什么，能直接解绑。
 *
 * 数据都是现成的：推荐预设 / 模型 / 美化 / 全局世界书 / 全局正则在 settings().profiles 里（工具箱自己记的），
 * 人设是酒馆自己的「连接」（power_user.persona_descriptions[id].connections）。
 *
 * 一张表，每项一个小块，点 ✕ 解绑，8 秒内可以撤销。预设、模型、人设、美化空着时点「＋ 选…」直接设。行末 ⋯：打开角色档案 / 改回全局。
 * 表格自己滚动、高度不超过窗口，横向滚动条一直在窗口底部；「角色」列和 ⋯ 列固定不动。
 * 点头像和名字也打开行末 ⋯ 的菜单。手机也是这张表（不用一张张点进去改）：「角色」列收窄，没有 ⋯ 列，左右滑看其他列。
 * 名字、各项的值放得下就一行，放不下最多两行，再长加「…」（全名：电脑鼠标移上去；手机名字看菜单顶上，值看选择框）。
 *
 * 「—」= 不换（保持换卡前的）。例外直接写出来：模型用预设专用模型、人设用酒馆的默认人设、美化用全局美化。
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { matchSearch } from '../../core/text';
import { allCharacters, apiLabel, archiveVersion, presetApi, presetNames, setCardTheme, thumbnailUrl } from '../../tools/cards/cards';
import { mayRevertCard, setCardPreset } from '../../preset/leave';
import { globalValue, presetModel, profileOf, regexName, revertCard, setCardItem } from '../../tools/env/setup';
import { loadThemes, LOOKS, stThemes, themesLoading } from '../../look/look';
import { cardLookTick, globalLookLabel, lookLabel, RBT_LOOK } from '../../look/cardLook';
import { envReport } from '../../tools/env/env';
import { currentModel, modelLabel, modelsApply, pickedModel, stModelList, type ModelChoice } from '../../tools/model';
import { APP_NAME, ctx, currentCharacter, loaded, settings, toast, type Any, type EnvProfile } from '../../st/st';
import { undoable } from '../undo';
import { personaIds, personaLabel, personaName, personaThumb, personaTitle } from '../../st/personas';
import { LOOK_NAME } from '../copy';
import { Empty, Tag, useBatch } from '../common';
import { MoreMenu } from '../Menu';
import { GLOBAL_TAB_LABELS, openDetail } from '../views';
import { bindPersona, boundPersonas, personaTick, unbindPersona, unlinkCardPersonas, watchPersonas } from './parts';
import { apiOpts } from '../../api/pick';
import { MenuHead, ModelForm, Popup, type Opt } from './setupParts';
import { IconPicker } from '../../shell/Home';
import { t } from '../../i18n/i18n';
import { SearchBox } from '../Field';

const COL = { preset: t('预设'), model: t('模型'), persona: t('用户人设'), theme: t('美化'), worlds: t('全局世界书'), regex: t('全局正则') };
const SHOW = 3;

interface Row {
  avatar: string;
  name: string;
  isCurrent: boolean;
  profile?: EnvProfile;
  presetMissing: boolean;
  presetOtherApi: boolean;
  /** 记的美化已经删掉了 */
  themeMissing: boolean;
  /** 没设专用模型、选了专用预设时，这张卡会用的模型：预设绑定的；预设没绑定、表头写的又是全局预设绑定的时，是全局模型 */
  inherited?: { model: ModelChoice; from: string };
  personas: { id: string; name: string }[];
  has: boolean;
  /** 上次聊天的时间（排序「最近聊过」用） */
  lastChat: number;
}

/** 没有自己的预设和模型的卡会用的模型：全局预设绑定的优先，没绑定才是全局模型（和 modelFor 一致）。 */
const globalPresetModel = () => (modelsApply() ? presetModel(String(globalValue('preset') ?? '')) : null);

function buildRows(): Row[] {
  const presets = new Set(presetNames());
  const api = presetApi();
  const cur = currentCharacter()?.avatar;
  const themes = new Set(stThemes.value.map((t) => t.name));
  const global = globalValue('model') as ModelChoice | null;
  const headIsPreset = !!globalPresetModel();
  const inherit = (name: string): Row['inherited'] => {
    if (!modelsApply()) return undefined;
    const m = presetModel(name);
    if (m) return { model: m, from: t('预设绑定的模型') };
    return headIsPreset && global ? { model: global, from: t('全局模型') } : undefined;
  };
  return allCharacters().map((ch: Any) => {
    const avatar = String(ch.avatar);
    const p = profileOf(avatar);
    const personas = boundPersonas(avatar).map((id) => ({ id, name: personaLabel(id) }));
    const rec = p?.preset;
    const usable = !!rec && rec.api === api && presets.has(rec.name);
    return {
      avatar,
      name: String(ch.name ?? ''),
      isCurrent: avatar === cur,
      profile: p,
      presetMissing: !!rec && rec.api === api && !presets.has(rec.name),
      presetOtherApi: !!rec && rec.api !== api,
      themeMissing: !!p?.theme && !p.theme.startsWith(RBT_LOOK) && themes.size > 0 && !themes.has(p.theme),
      inherited: !p?.model && usable ? inherit(rec.name) : undefined,
      personas,
      has: !!p || personas.length > 0,
      lastChat: Number(ch.date_last_chat) || 0,
    };
  });
}

// ------------------------------------------------------------ 解绑 + 撤销 ---


async function unbindPreset(r: Row): Promise<void> {
  const was = r.profile?.preset?.name;
  if (!was) return;
  if (!(await setCardPreset(r.avatar, r.name, null))) return;
  undoable(was, () => { void setCardPreset(r.avatar, r.name, was); });
}

function unbindModel(r: Row): void {
  const was = r.profile?.model;
  if (!was) return;
  void setCardItem(r.avatar, r.name, 'model', null);
  undoable(modelLabel(was), () => { void setCardItem(r.avatar, r.name, 'model', was); });
}

function unbindTheme(r: Row): void {
  const was = r.profile?.theme;
  if (!was) return;
  setCardTheme(r.avatar, r.name, null);
  undoable(was, () => setCardTheme(r.avatar, r.name, was));
}

/** 美化找不到时的小字：这张卡会用全局美化。 */
function themeNote(r: Row): string | undefined {
  return r.themeMissing ? t('找不到这个美化，这张卡会用全局美化。') : undefined;
}

function unbindPersonaUndo(r: Row, id: string, name: string): void {
  unbindPersona(id, r.avatar);
  undoable(name, () => bindPersona(id, r.avatar));
}

type ListKey = 'worlds' | 'regex';
/** 这张卡专用的全局世界书 / 全局正则开关：[键, 显示的字]。 */
function listOf(r: Row, k: ListKey): [string, string][] {
  const m = r.profile?.[k] ?? {};
  return Object.entries(m).map(([key, on]) => { const name = k === 'regex' ? regexName(key) : key; return [key, on ? t('启用 {name}', { name }) : t('停用 {name}', { name })]; });
}

function unbindItem(r: Row, k: ListKey, key: string, text: string): void {
  const was = r.profile?.[k]?.[key];
  if (was === undefined) return;
  const item = `${k === 'worlds' ? 'w' : 'r'}:${key}`;
  void setCardItem(r.avatar, r.name, item, null);
  undoable(text, () => { void setCardItem(r.avatar, r.name, item, was); });
}

async function unbindAll(r: Row): Promise<void> {
  if (!(await mayRevertCard(r.avatar))) return;
  const undo = await revertCard(r.avatar);
  const relink = await unlinkCardPersonas(r.avatar);
  toast('success', t('「{name}」的设置已全部改回全局，人设也已解除绑定。点这里撤销。', { name: r.name }), APP_NAME, {
    timeOut: 8000,
    onclick: async () => { await undo(); await relink(); },
  });
}

// ------------------------------------------------------------ 直接设专用预设 / 模型 ---

type PickKey = 'preset' | 'model' | 'persona' | 'theme';
const PICK_LABEL: Record<PickKey, string> = { preset: t('选预设'), model: t('选模型'), persona: t('选人设'), theme: t('选美化') };
/** 选择框标题「「卡名」的专用预设」、设好后的通知，每项一句完整的话。 */
type Vars = Record<string, string>;
const PICK_TITLE: Record<PickKey, (v: Vars) => string> = {
  preset: (v) => t('「{name}」绑定的预设', v), model: (v) => t('「{name}」绑定的模型', v),
  persona: (v) => t('「{name}」的用户人设', v), theme: (v) => t('「{name}」绑定的美化', v),
};
const PICK_DONE: Record<PickKey, (v: Vars) => string> = {
  preset: (v) => t('已把「{name}」绑定的预设设为「{label}」。{next}', v), model: (v) => t('已把「{name}」绑定的模型设为「{label}」。{next}', v),
  persona: (v) => t('已把「{name}」的用户人设设为「{label}」。{next}', v), theme: (v) => t('已把「{name}」绑定的美化设为「{label}」。{next}', v),
};

/** 设好了说一声：不在聊的卡只是记下来，下次进这张卡才换。 */
async function bindItem(r: Row, k: PickKey, value: string | ModelChoice, label: string): Promise<void> {
  let now = r.isCurrent;
  if (k === 'persona') {
    bindPersona(String(value), r.avatar);
    // 正在聊的卡马上换上；这段聊天锁定了别的人设就不换（和角色档案一样）
    if (now && !ctx().chatMetadata?.persona) await loaded.personas?.setUserAvatar?.(String(value));
    else now = false;
  } else if (k === 'theme') setCardTheme(r.avatar, r.name, String(value));
  else if (k === 'preset') { if (!(await setCardPreset(r.avatar, r.name, String(value)))) return; } else await setCardItem(r.avatar, r.name, k, value);
  toast('success', PICK_DONE[k]({ name: r.name, label, next: now ? t('现在已经换上。') : t('下次进这张卡时换上。') }), APP_NAME);
}

function pickOptions(k: PickKey, source: string, pick: (v: string | ModelChoice, label: string) => void): Opt[] {
  if (k === 'preset') return presetNames().map((n) => ({ key: n, title: n, onPick: () => pick(n, n) }));
  if (k === 'model') return [...apiOpts(null, (m) => pick(m, modelLabel(m))).map((o) => ({ ...o, group: 'API' })), ...stModelList(source).map((o) => ({ key: o.id, title: o.label, group: t('当前 API 的模型'), onPick: () => pick(pickedModel(source, o.id), o.id) }))];
  if (k === 'persona') return personaIds().map((id) => ({ key: id, title: personaName(id), sub: personaTitle(id) || undefined, lead: personaThumb(id), onPick: () => pick(id, personaName(id)) }));
  return [
    ...LOOKS.map((l) => ({ key: `${RBT_LOOK}${l.id}`, title: `${LOOK_NAME} · ${l.label}`, sub: l.desc, onPick: () => pick(`${RBT_LOOK}${l.id}`, `${LOOK_NAME} · ${l.label}`) })),
    ...stThemes.value.map((t) => ({ key: t.name, title: t.name, onPick: () => pick(t.name, t.name) })),
  ];
}

/** 空着的格子里的「＋ 选预设」「＋ 选模型」「＋ 选人设」「＋ 选美化」：点了弹出选择框（电脑贴着按钮，手机从底部弹出）。 */
function AddPick({ r, k }: { r: Row; k: PickKey }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const pick = (value: string | ModelChoice, label: string) => { close(); void bindItem(r, k, value, label); };
  const source = currentModel()?.source ?? String(ctx().chatCompletionSettings?.chat_completion_source ?? '');
  return (
    <Popup title={PICK_TITLE[k]({ name: r.name })} open={open} onClose={close} options={open ? pickOptions(k, source, pick) : []} folders={k === 'preset' || k === 'persona' ? k : undefined} fixed cls="rbt-ct-addpick"
      bottom={k === 'model' ? <><MenuHead>{t('列表里没有，手动填写')}</MenuHead><ModelForm initial={{ source, model: '' }} onUse={(m) => pick(m, m.model)} /></> : undefined}>
      <button type="button" class="rbt-ct-add" aria-expanded={open} aria-haspopup="listbox" onClick={() => setOpen(!open)}>
        <i class="fa-solid fa-plus" aria-hidden="true" /> {PICK_LABEL[k]}
      </button>
    </Popup>
  );
}

// ------------------------------------------------------------ 小块 ---

function Pill({ text, onRemove, tone, sub, full }: { text: string; onRemove?: () => void; tone?: 'warn'; sub?: string; full?: string }) {
  return (
    <span class="rbt-ct-cellitem">
      <span class={`rbt-ct-pill ${tone ? `tone-${tone}` : ''}`}>
        <span class="rbt-ct-pill-text" title={full ?? text}>{text}</span>
        {onRemove && <button type="button" class="rbt-ct-x" title={t('解除绑定「{name}」', { name: text })} aria-label={t('解除绑定「{name}」', { name: text })} onClick={onRemove}><i class="fa-solid fa-xmark" /></button>}
      </span>
      {sub && <small class={`rbt-ct-sub ${tone ? `tone-${tone}` : ''}`}>{sub}</small>}
    </span>
  );
}

const Dash = () => <span class="rbt-ct-none">—</span>;
const Soft = ({ text, full, sub }: { text: string; full?: string; sub: string }) => <span class="rbt-ct-soft" title={full}>{text}<small>{sub}</small></span>;

function ListCell({ r, k }: { r: Row; k: ListKey }) {
  const [all, setAll] = useState(false);
  const list = listOf(r, k);
  if (!list.length) return <Dash />;
  const shown = all ? list : list.slice(0, SHOW);
  return (
    <span class="rbt-ct-pills">
      {shown.map(([key, text]) => <Pill key={key} text={text} onRemove={() => unbindItem(r, k, key, text)} />)}
      {list.length > SHOW && <button type="button" class="rbt-ct-more" onClick={() => setAll(!all)}>{all ? t('收起') : `+${list.length - SHOW}`}</button>}
    </span>
  );
}

function PresetCell({ r }: { r: Row }) {
  const p = r.profile?.preset;
  if (!p) return <AddPick r={r} k="preset" />;
  if (r.presetMissing) return <Pill text={p.name} tone="warn" sub={t('找不到这个预设，这张卡会用全局预设。')} onRemove={() => unbindPreset(r)} />;
  if (r.presetOtherApi) return <Pill text={p.name} sub={t('这个预设是「{api}」用的，现在连的是「{now}」，这张卡会用全局预设。', { api: apiLabel(p.api), now: apiLabel(presetApi()) })} onRemove={() => unbindPreset(r)} />;
  return <Pill text={p.name} onRemove={() => unbindPreset(r)} />;
}

function ModelCell({ r }: { r: Row }) {
  // 表里只写模型名（API 名太长），鼠标移上去看全称
  if (r.profile?.model) return <Pill text={r.profile.model.model} full={modelLabel(r.profile.model)} onRemove={() => unbindModel(r)} />;
  const add = modelsApply() ? <AddPick r={r} k="model" /> : null;
  // 继承来的模型在上，「＋ 选模型」固定在下一行（并排时有的放得下、有的被挤下去，参差不齐）
  if (r.inherited) return <span class="rbt-ct-stack"><Soft text={r.inherited.model.model} full={modelLabel(r.inherited.model)} sub={r.inherited.from} />{add}</span>;
  return add ?? <Dash />;
}

function PersonaCell({ r }: { r: Row }) {
  if (r.personas.length) return <span class="rbt-ct-pills">{r.personas.map((p) => <Pill key={p.id} text={p.name} onRemove={() => unbindPersonaUndo(r, p.id, p.name)} />)}</span>;
  // 全局人设写在表头，这里不每行重复
  return <AddPick r={r} k="persona" />;
}

function ThemeCell({ r }: { r: Row }) {
  const t = r.profile?.theme;
  // 全局美化写在表头，这里不每行重复
  if (!t) return <AddPick r={r} k="theme" />;
  return <Pill text={lookLabel(t)} tone={r.themeMissing ? 'warn' : undefined} sub={themeNote(r)} onRemove={() => unbindTheme(r)} />;
}

/** 这一行的菜单：行末的 ⋯ 打开；点「角色」列的头像和名字（children）也打开同一个。手机上底部菜单顶上是头像和全名。 */
function RowMenu({ r, children }: { r: Row; children?: preact.ComponentChildren }) {
  return (
    <MoreMenu title={r.name} img={thumbnailUrl(r.avatar)} start={!!children} items={[
      { icon: 'fa-id-card', text: t('打开角色档案'), onClick: () => openDetail({ kind: 'card', avatar: r.avatar }, GLOBAL_TAB_LABELS.cards) },
      ...(r.has ? [{ icon: 'fa-rotate-left', text: t('全部改回全局'), danger: true, onClick: () => { void unbindAll(r); } }] : []),
    ]}>{children}</MoreMenu>
  );
}

// ------------------------------------------------------------ 页面 ---

function useRows(): Row[] {
  // 改了推荐 / 记住的设置（archiveVersion）、人设绑定（personaTick）、换了聊天（envReport）都重新算
  void personaTick.value;
  void archiveVersion.value;
  void envReport.value;
  void stThemes.value;
  void cardLookTick.value;
  useEffect(watchPersonas, []);
  // 要知道记的美化还在不在
  useEffect(() => { if (!stThemes.value.length && !themesLoading.value) void loadThemes(); }, []);
  return buildRows();
}

type Sort = 'custom' | 'recent' | 'name';
const SORT_TEXT: Record<Sort, string> = { custom: t('改过设置的在前'), recent: t('最近聊过'), name: t('名称') };
const SORT_KEY = 'rbt-ct-sort';

/** 正在聊的卡一直排第一；其余按选的方式排。 */
function sortRows(rows: Row[], sort: Sort): Row[] {
  const name = (a: Row, b: Row) => a.name.localeCompare(b.name, 'zh');
  const by = sort === 'name' ? name : sort === 'recent' ? (a: Row, b: Row) => b.lastChat - a.lastChat || name(a, b) : (a: Row, b: Row) => Number(b.has) - Number(a.has) || name(a, b);
  return [...rows].sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent) || by(a, b));
}

function Toolbar({ q, setQ, sort, setSort, count }: { q: string; setQ: (v: string) => void; sort: Sort; setSort: (v: Sort) => void; count: number }) {
  return (
    <div class="rbt-ct-bar">
      <SearchBox class="rbt-ct-search" placeholder={t('搜索角色')} value={q} onInput={setQ} />
      <IconPicker icon="fa-arrow-down-wide-short" name={t('排序')} label={t('排序：{v}', { v: SORT_TEXT[sort] })} title={t('排序方式')} value={sort} onChange={(v) => setSort(v as Sort)}
        options={(Object.keys(SORT_TEXT) as Sort[]).map((k) => ({ value: k, text: SORT_TEXT[k] }))} />
      <small class="rbt-muted rbt-ct-count">{t('{n} 张卡', { n: count })}</small>
    </div>
  );
}

export function CardsTablePage() {
  const rows = useRows();
  const [q, setQ] = useState('');
  const [sort, setSortState] = useState<Sort>(() => {
    try { const v = localStorage.getItem(SORT_KEY) as Sort; return v in SORT_TEXT ? v : 'custom'; } catch { return 'custom'; }
  });
  const setSort = (v: Sort) => { setSortState(v); try { localStorage.setItem(SORT_KEY, v); } catch { /* ignore */ } };
  const shown = sortRows(rows.filter((r) => matchSearch(q, r.name)), sort);
  return (
    <div class="rbt-page rbt-ct">
      <Toolbar q={q} setQ={setQ} sort={sort} setSort={setSort} count={shown.length} />
      {!shown.length && <Empty>{t('没有符合的角色')}</Empty>}
      {/* 换了搜索词或排序：从头画起，回到最上面 */}
      {shown.length > 0 && <Table key={`${sort}|${q}`} rows={shown} />}
    </div>
  );
}

/** 头像和名字：点了打开这一行的菜单。名字最多两行；「正在聊」放不下时换到名字下面一行。 */
function Who({ r }: { r: Row }) {
  return (
    <RowMenu r={r}>
      <span class="rbt-ct-who">
        <img class="rbt-ct-avatar" src={thumbnailUrl(r.avatar)} alt="" loading="lazy" />
        <span class="rbt-ct-who-t"><span class="rbt-ct-name">{r.name}</span>{r.isCurrent && <Tag tone="accent">{t('正在聊')}</Tag>}</span>
      </span>
    </RowMenu>
  );
}

/** 表格左右还有没露出来的列：那一边固定的列加一道阴影，提示能横着滚。 */
function useEdges(): [preact.RefObject<HTMLDivElement>, string, () => void] {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState('');
  const measure = () => {
    const el = ref.current;
    if (!el) return;
    const left = el.scrollLeft > 2, right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setEdge(`${left ? ' more-left' : ''}${right ? ' more-right' : ''}`);
  };
  // 窗口变宽变窄、表格变长变短（筛选、搜索）都要重新量
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => ro.disconnect();
  }, []);
  return [ref, edge, measure];
}

/** 表头：列名，下面一行小字写没设专用的卡用的是什么，不在每一行重复。 */
function Head({ k, g }: { k: PickKey; g: string }) {
  const bound = k === 'model' ? globalPresetModel()?.model : undefined;
  const text = bound ? t('全局预设绑定：{v}', { v: bound }) : g && t('全局：{v}', { v: g });
  return <th>{COL[k]}{text && <small class="rbt-ct-th-g" title={text}>{text}</small>}</th>;
}

function globals(): Record<PickKey, string> {
  const def = String(ctx().powerUserSettings?.default_persona ?? '');
  // 文本补全时不写：酒馆里还留着聊天补全的模型，但现在用不到
  const model = modelsApply() ? globalValue('model') as ModelChoice | null : null;
  return {
    preset: String(globalValue('preset') ?? ''),
    model: model?.model ?? '',
    persona: def && ctx().powerUserSettings?.personas?.[def] ? personaLabel(def) : '',
    theme: globalLookLabel(),
  };
}

/** 一次画多少行，快滑到底再加这么多（见 useBatch）。 */
const STEP = 60;

function Table({ rows }: { rows: Row[] }) {
  const [ref, edge, measure] = useEdges();
  const [n, , more] = useBatch(ref, rows.length, STEP);
  const g = globals();
  return (
    <div ref={ref} class={`rbt-ct-scroll${edge}`} onScroll={measure}>
      <table class="rbt-ct-table">
        <thead>
          <tr><th>{t('角色@@列')}</th><Head k="preset" g={g.preset} /><Head k="model" g={g.model} /><Head k="persona" g={g.persona} /><Head k="theme" g={g.theme} /><th>{COL.worlds}</th><th>{COL.regex}</th><th /></tr>
        </thead>
        <tbody>
          {rows.slice(0, n).map((r) => (
            <tr key={r.avatar} class={r.isCurrent ? 'current' : ''}>
              <td><Who r={r} /></td>
              <td><PresetCell r={r} /></td>
              <td><ModelCell r={r} /></td>
              <td><PersonaCell r={r} /></td>
              <td><ThemeCell r={r} /></td>
              <td><ListCell r={r} k="worlds" /></td>
              <td><ListCell r={r} k="regex" /></td>
              <td><RowMenu r={r} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      {more}
    </div>
  );
}
