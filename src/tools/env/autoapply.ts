/**
 * 换卡时换上这张卡的本卡专用（规则见 dev/角色档案重做-spec.md 和 setup.ts）。
 *
 * 要换的（按优先级）：
 * 1. 这张卡的本卡专用：预设、模型、全局世界书 / 全局正则在这张卡停用或启用（只给这张卡用的书是附加世界书，酒馆自己加载）；
 * 2. 没设专用的项只做确定该做的事：
 *    - 预设专用模型（预设文件里存的，见 setup.ts modelFor）；
 *    - 别的卡绑定的世界书被开成了全局 → 关掉。
 * 换之前记下原值（baseline），离卡（回首页、进群聊）时换回去；直接换到别的卡时，换回全局和换上那张卡的合在一起只换一次。
 * 插件（酒馆不能在运行中开关）提示一键启用并刷新。
 */
import { t } from '../../i18n/i18n';
import { cancelQueued, opensBusy, queueOpen, type Turn } from '../../core/openQueue';
import { signal } from '@preact/signals';
import { presetScriptLine } from '../scripts/notice';
import { canSwitchChat, ctx, currentCharacter, loaded, settings, toast, type Any } from '../../st/st';
import { cardInfo, currentPresetName, findChar, extStatus, importCardWorld, installedExtensions, presetApi, presetNames, requiredExtensions } from '../cards/cards';
import { refreshEnv } from './env';
import { activeConnection, apiConnected, currentModel, missedText, modelLabel, modelsApply, sameModel, type ModelChoice } from '../model';
import { openDrawer } from '../../shell/drawers';
import { mark } from '../../st/perf';
import { bookOwners, globalRegex, globalWorlds, inTurn, modelFor, moveTo, owed, ownBooks, liveValue, overriddenKeys, profileOf, recordBaseline, wear } from './setup';

export interface PluginNeed { id: string; name: string; status: 'disabled' | 'missing' }

export interface ApplyPlan {
  avatar: string;
  cardName: string;
  preset?: string;
  /** Model to end up on (card's, else its preset's); checked again after the preset switch. */
  model?: ModelChoice;
  worldsOn: string[];
  worldsOff: string[];
  regexOn: { id: string; name: string }[];
  regexOff: { id: string; name: string }[];
  plugins: PluginNeed[];
}

/**
 * 换卡时正在换成的预设名（换完是 null）。酒馆要等这一步做完才显示聊天，手机上要一秒多，
 * 导航条下沿显示一条进度条，让人知道没卡住。
 */
export const applyingPreset = signal<string | null>(null);
/**
 * 换卡时正在给哪张卡换配置（导入世界书、换预设 / 世界书 / 正则），换完是 null。
 * 导航条下沿的进度条看这个：超过 4 秒酒馆先显示聊天（见 index.tsx），这时进度条还在，说明后台还在换。
 */
export const applyingCard = signal<string | null>(null);

export function planFor(char: Any): ApplyPlan {
  const avatar: string = char.avatar;
  const profile = profileOf(avatar);
  const api = presetApi();
  // 上一张卡换上的还没换回时，按换回全局之后的样子算
  const back = owed(avatar);
  const base = (key: string) => (key in back ? back[key] : liveValue(key));
  const cur = String(base('preset') ?? '');

  const plan: ApplyPlan = { avatar, cardName: char.name, worldsOn: [], worldsOff: [], regexOn: [], regexOff: [], plugins: [] };

  // --- preset
  if (profile?.preset && profile.preset.api === api && profile.preset.name !== cur && presetNames().includes(profile.preset.name)) {
    plan.preset = profile.preset.name;
  }
  const targetPreset = plan.preset ?? cur;

  // --- model: 角色卡专用模型 > 预设专用模型；都没有不换（用全局模型）
  const wantModel = modelFor(avatar, targetPreset);
  if (wantModel && modelsApply()) plan.model = wantModel;

  // --- global lorebooks: 本卡专用的照它；其余只关掉别的卡的书
  const now = [...new Set([...globalWorlds(), ...Object.keys(back).filter((k) => k.startsWith('w:')).map((k) => k.slice(2))])].filter((w) => base(`w:${w}`));
  const existing = new Set<string>(loaded.worldInfo?.world_names ?? []);
  const set = profile?.worlds ?? {};
  for (const [w, on] of Object.entries(set)) {
    if (on && !now.includes(w) && existing.has(w)) plan.worldsOn.push(w);
    if (!on && now.includes(w)) plan.worldsOff.push(w);
  }
  const others = bookOwners(avatar);
  const mine = ownBooks(avatar);
  for (const w of now) if (!(w in set) && others.has(w) && !mine.has(w)) plan.worldsOff.push(w);

  // --- global regex: 本卡专用的照它
  for (const r of globalRegex()) {
    const id = String(r.id);
    const want: boolean | undefined = profile?.regex?.[id];
    if (want === undefined) continue;
    const on = !!base(`r:${id}`);
    if (want && !on) plan.regexOn.push({ id, name: r.scriptName || t('(未命名正则)') });
    if (!want && on) plan.regexOff.push({ id, name: r.scriptName || t('(未命名正则)') });
  }

  // --- plugins (reported; enabling needs a page reload)
  const installed = installedExtensions();
  for (const r of requiredExtensions(cardInfo(char))) {
    const st = extStatus(r.req, installed);
    if (st.status === 'disabled' && st.match) plan.plugins.push({ id: st.match.id, name: st.match.name, status: 'disabled' });
    if (st.status === 'missing') plan.plugins.push({ id: '', name: r.req.name, status: 'missing' });
  }
  return plan;
}

/** 计划里要换的项（setup.ts 的键）。 */
function targetsOf(plan: ApplyPlan, withModel: boolean): Record<string, unknown> {
  const t: Record<string, unknown> = {};
  if (plan.preset) t.preset = plan.preset;
  if (withModel && plan.model && !sameModel(plan.model, currentModel())) t.model = plan.model;
  for (const w of plan.worldsOn) t[`w:${w}`] = true;
  for (const w of plan.worldsOff) t[`w:${w}`] = false;
  for (const r of plan.regexOn) t[`r:${r.id}`] = true;
  for (const r of plan.regexOff) t[`r:${r.id}`] = false;
  return t;
}

/**
 * 换上这张卡的设置。`deferModel` 时先把预设、世界书、正则换好就返回（换卡时酒馆在等这一步才显示聊天），
 * 模型放到后面再换：换模型要连 API、等模型列表，手机上要一两秒，而显示聊天用不到它。
 * 离卡时要换回的都记原值：本卡专用的项、这张卡换上的模型（卡专用或预设专用的）、因为绑在别的卡上而停用的全局书。
 * 没什么要换的也要走一遍：本卡专用的项要记下原值（这时在全局工具箱里改全局，这张卡才能接着用自己的），上一张卡没换回的也在这里换回。
 */
export async function applyPlan(plan: ApplyPlan, opts: { deferModel?: boolean; onModel?: (changes: string[]) => void } = {}): Promise<string[]> {
  const changes: string[] = [];
  // 换卡要好几秒：中途玩家又点了别的卡，剩下的步骤就不做了，免得这张卡的预设、世界书落到那张卡上
  const moved = () => String(currentCharacter()?.avatar ?? '') !== plan.avatar;
  const profile = profileOf(plan.avatar);
  const own = overriddenKeys(profile).filter((k) => !(k === 'preset' && profile?.preset?.api !== presetApi()));
  const first = targetsOf(plan, !opts.deferModel);
  const wasOnline = apiConnected();
  // 本卡专用的项都记原值，包括进卡时本来就一样的（这时在全局工具箱里改全局，这张卡才能接着用自己的）。
  // 模型只要这张卡要换（卡专用或预设专用的）也记：换预设时酒馆会顺带换模型，离卡要换回全局模型
  // 绑在别的卡上的全局书只在这张卡里停用：不记原值的话，离卡后它就不再是全局的了，玩家设的全局世界书会丢
  const mine = [...new Set([...own, ...(plan.model ? ['model'] : []), ...plan.worldsOff.map((w) => `w:${w}`)])];
  // 这张卡要换模型（本卡专用或预设推荐的，模型可能稍后才换）：换预设顺带换掉模型是预料之中，不弹「模型变了」
  // 换成功的项里也有换回全局的（上一张卡的），那些不报
  const done = new Set(await moveTo(plan.avatar, first, mine, { inChatLoad: true, quiet: !!plan.model }));
  if (plan.preset && done.has('preset')) {
    changes.push(t('预设换成「{name}」', { name: plan.preset! }));
    const sl = presetScriptLine(plan.preset!);
    if (sl) changes.push(sl);
  }
  if ('model' in first && done.has('model')) changes.push(t('模型换成 {model}', { model: modelLabel(plan.model!) }));
  for (const w of plan.worldsOff) if (done.has(`w:${w}`)) changes.push(t('关掉全局世界书「{name}」', { name: w }));
  for (const w of plan.worldsOn) if (done.has(`w:${w}`)) changes.push(t('打开全局世界书「{name}」', { name: w }));
  for (const r of plan.regexOff) if (done.has(`r:${r.id}`)) changes.push(t('关掉全局正则「{name}」', { name: r.name }));
  for (const r of plan.regexOn) if (done.has(`r:${r.id}`)) changes.push(t('打开全局正则「{name}」', { name: r.name }));
  refreshEnv();
  if (opts.deferModel) {
    // 不等它：让酒馆先把聊天显示出来。排在队里：这期间玩家切了卡或在角色档案里改了，先做那些
    void inTurn(async () => {
      mark('后台换模型开始');
      let more: string[] = [];
      try {
        // 排到的时候再定换成哪个：玩家可能刚在角色档案里换了预设或模型
        const m = modelsApply() ? modelFor(plan.avatar, currentPresetName()) : undefined;
        if (m && !moved() && !sameModel(m, currentModel())) {
          const ok = (await wear(plan.avatar, { model: m })).length > 0;
          more = ok ? [t('模型换成 {model}', { model: modelLabel(m) })] : m.follow ? [] : [t('没能换成模型 {model}', { model: modelLabel(m) })];
          if (!ok && m.follow && !moved()) toast('warning', missedText(m), t('模型'), { onclick: () => openDrawer('api'), timeOut: 8000 });
        } else if (!moved() && (m || own.includes('model'))) recordBaseline(plan.avatar, { model: currentModel() });
      } catch (e) { console.error('[RedBird] model switch failed', e); }
      // 进卡前 API 连着，换了预设（酒馆换完会等连接，最多 10 秒）、模型不用再换，结果没连上：报出来。原因不知道，不写
      if (done.has('preset') && !more.length && !moved() && wasOnline && !apiConnected()) {
        toast('warning', t('没连上 {api}。点这里打开「API 设置」。', { api: activeConnection().api }), t('换卡'), { onclick: () => openDrawer('api'), timeOut: 9000 });
      }
      if (more.length && !moved()) refreshEnv();
      opts.onModel?.(more);
    });
  }
  return changes;
}

/** Enable extensions (ST needs a reload for them to load). */
export async function enablePluginsAndReload(ids: string[]): Promise<void> {
  const ext = loaded.extensions;
  if (!ext?.enableExtension || !ids.length) return;
  // ST names extensions "third-party/<folder>"; ids here are folder names.
  for (const id of ids) await ext.enableExtension(id.startsWith('third-party/') ? id : `third-party/${id}`, false);
  location.reload();
}

let lastAvatar: string | null = null;
let switchSeq = 0;

/** Called on chat change. 进卡：换上这张卡的（上一张卡换上的一起换回）。回首页、进群聊：换回全局。 */
export function autoApplyOnSwitch(openStatus: () => void): Promise<void> {
  const c = ctx();
  const char = c.groupId ? null : c.characters?.[Number(c.characterId)];
  const avatar: string | null = char?.avatar ?? null;
  if (avatar && avatar === lastAvatar) { chatLoaded(); return Promise.resolve(); }
  lastAvatar = avatar;
  const my = ++switchSeq;
  // 现在就设，不等排到自己：顶栏的进度条从点下去一直走到换完，中间不断（见 Shell.tsx 的 progress）
  applyingCard.value = char?.name ?? null;
  // 一次只换一张：后来的那次等前面的（离卡、进卡、后台换模型、玩家手动改的）都做完再开始（setup.ts 的 inTurn）
  return inTurn(async () => {
    if (!char) {
      if (settings().baseline) await moveTo(null, {}, [], { inChatLoad: true });
      return;
    }
    if (my !== switchSeq) return;
    await applyForCard(char, openStatus);
    // 先结束的那次不能把后来那张卡的进度条清掉
  }).finally(() => { if (my === switchSeq) { applyingCard.value = null; chatLoaded(); } });
}

/**
 * 玩家正在等的事：打开一张卡（avatar）或一个群聊（group），chat 是指定要开的那个存档（没指定就是它上次的存档）。
 * loaded = 酒馆已经读完聊天（之后是换预设、酒馆和插件各自准备）。
 */
export interface Waiting { id: number; name: string; avatar?: string; group?: string; chat?: string; loaded: boolean }
export const waiting = signal<Waiting | null>(null);
/** 酒馆现在开着的就是等的那一个。连点两张卡时，前一张卡的事件不能推进、撤掉后一张卡的提示。 */
export function arrived(w: Waiting): boolean {
  const c = ctx();
  const here = w.group ? String(c.groupId ?? '') === w.group : String(currentCharacter()?.avatar ?? '') === w.avatar;
  return here && (!w.chat || String(c.getCurrentChatId?.() ?? '') === w.chat);
}
/**
 * 顶栏「正在打开」的那行小字从「正在读取聊天」往下走。和「正在换成预设」同一拍设（applyForCard），
 * 不在刚收到酒馆的事件时设：中间隔十几毫秒，会先闪一下「酒馆和插件正在准备聊天」。
 */
function chatLoaded(): void {
  const w = waiting.value;
  if (w && !w.loaded && arrived(w)) waiting.value = { ...w, loaded: true };
}
/** 后开始的那次接手界面上的提示：先结束的只清自己的（看 id） */
let waitSeq = 0;

/** 等浏览器把刚改的界面画出来（页面在后台时不出帧，最多等 150 毫秒）。 */
const afterPaint = () => new Promise<void>((r) => { requestAnimationFrame(() => setTimeout(r, 0)); setTimeout(r, 150); });

type Target = { name: string; char?: Any; group?: string; chat?: string };
const waitFor = (id: number, who: Target): Waiting => ({ id, name: who.name, avatar: who.char?.avatar, group: who.group, chat: who.chat, loaded: false });

/** 玩家回首页、点了已经开着的卡：还在排队的不开，「正在打开」也收掉。loading = 点的可能就是正在开的这张，还没读完时提示要留着 */
export function cancelOpening(loading = false): void {
  cancelQueued();
  if (waiting.value && !(loading && arrived(waiting.value))) waiting.value = null;
}

/** 同一张卡里换存档很快，不显示「正在打开」。前面还有一个没开完时要等，就照常显示 */
export function openQuietly(who: Target, job: (turn: Turn) => Promise<unknown>): Promise<boolean> {
  if (opensBusy()) return opening(who, job);
  const w = waitFor(0, who);
  return queueOpen(() => arrived(w), job);
}

/**
 * 打开一张卡或一个群聊（job）。点了以后酒馆要忙几秒、页面不动，所以先把「正在打开谁」画出来，再让酒馆开始。
 * 画在哪见 Shell.tsx 的 OpeningWho。返回 false = 等的时候玩家又点了别的，没有开。
 */
export async function opening(who: Target, job: (turn: Turn) => Promise<unknown>): Promise<boolean> {
  const id = ++waitSeq;
  const w = waitFor(id, who);
  waiting.value = w;
  try {
    return await queueOpen(() => arrived(w), async (turn) => { await afterPaint(); if (turn.latest()) await job(turn); });
  } finally { if (waiting.value?.id === id) waiting.value = null; }
}

/**
 * 打开一张卡（显示「正在打开」）。卡在酒馆列表里的位置等酒馆真要开的时候才找：先画提示的那一下列表可能刷新，位置会变。
 * 找不到这张卡返回 false。
 */
export async function openCard(avatar: string, name?: string): Promise<boolean> {
  const char = findChar(avatar)?.char;
  if (!char) return false;
  await opening({ name: name ?? String(char.name), char }, async (turn) => {
    const at = findChar(avatar);
    // 排队的时候可能开始生成了：再问一次，不然酒馆什么也不做，玩家不知道为什么
    if (!at || !canSwitchChat()) return;
    await ctx().selectCharacterById(at.chid);
    // 读到一半列表刷新、卡的位置变了：酒馆丢掉了读到的内容，聊天是空的。重新读一次
    const c = ctx();
    const here = currentCharacter();
    if (turn.shown() || here?.avatar !== avatar || c.chat?.length) return;
    turn.hold();
    await c.openCharacterChat(String(here.chat));
  });
  return !!findChar(avatar);
}

/** 换到这张卡时会自动导入它自带的世界书（要写卡） */
export function willImportBook(char: Any): boolean {
  const w = cardInfo(char).world;
  return !!settings().autoImportWorld && !!w.embedded && (w.state === 'missing' || w.state === 'unbound');
}

async function applyForCard(char: Any, openStatus: () => void): Promise<void> {
  // The card's own lorebook first (same rule as 角色档案: only creates, never overwrites).
  const imported: string[] = [];
  const w = cardInfo(char).world;
  if (willImportBook(char)) {
    chatLoaded();
    mark('换配套：导入卡里的世界书');
    if ((await importCardWorld(char.avatar, { quiet: true })) === 'imported') imported.push(t('从卡里导入并绑定了世界书「{name}」', { name: w.importName }));
  }
  if (String(currentCharacter()?.avatar ?? '') !== char.avatar) return;
  const plan = planFor(char);
  const tell = (changes: string[]) => {
    if (String(currentCharacter()?.avatar ?? '') !== char.avatar) return;
    if (changes.length) toast('success', t('进「{name}」时换了：{changes}。点这里查看。', { name: char.name, changes: changes.join(t('；')) }), t('换卡'), { onclick: openStatus, timeOut: 9000 });
  };
  // 模型在聊天显示出来之后再换，两步都完成后一起提示（谁先完成都行）
  let first: string[] | null = null;
  let later: string[] | null = null;
  const both = () => { if (first && later) tell([...first, ...later]); };
  applyingPreset.value = plan.preset ?? null;
  chatLoaded();
  mark(`换配套开始${plan.preset ? `（要换预设「${plan.preset}」）` : ''}`);
  try {
    first = [...imported, ...(await applyPlan(plan, { deferModel: true, onModel: (more) => { later = more; both(); mark(`后台换模型做完${more.length ? '：' + more.join('；') : '（不用换）'}`); } }))];
  } finally {
    applyingPreset.value = null;
  }
  mark(`换配套做完${first.length ? '：' + first.join('；') : '（没有要换的）'}`);
  both();
  const disabled = plan.plugins.filter((p) => p.status === 'disabled');
  const missing = plan.plugins.filter((p) => p.status === 'missing');
  if (disabled.length || missing.length) {
    const parts = [
      disabled.length && t('未启用：{list}', { list: disabled.map((p) => p.name).join(t('、')) }),
      missing.length && t('未安装：{list}', { list: missing.map((p) => p.name).join(t('、')) }),
    ].filter(Boolean);
    toast('warning', t('「{name}」需要的插件{parts}。点这里处理。', { name: char.name, parts: parts.join(t('；')) }), t('换卡'), { onclick: openStatus, timeOut: 9000 });
  }
}
