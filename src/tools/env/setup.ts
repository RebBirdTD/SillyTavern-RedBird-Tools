/**
 * 全局 / 本卡专用（规则见 dev/角色档案重做-spec.md）。
 *
 * - 全局 = 酒馆现在的设置，不另外存。本卡专用存在 profiles[卡]，只存和全局不一样的项。
 * - 进卡换上本卡专用之前，把这些项原来是什么记进 settings().baseline；离卡（回首页、进群聊）时换回去（见 moveTo）。
 *   直接换到别的卡时，换回全局和那张卡要换的合在一起只换一次。
 *   刷新页面不算离卡：记录还在、那张卡没开着 = 还没换回（回到那张卡不用换）；这时全局是什么照样用 globalValue 读。
 *   只记本卡专用的项。这张卡换上的模型（卡专用或预设专用）也记，离卡换回全局模型。关掉别的卡的书、正则归属这些规则改的，改了就留着，不记、不换回。
 * - 角色档案里改的才算本卡专用（setCardItem）；酒馆面板里改的都是全局：换上的项在酒馆里被改了，就不再换回（heldItem）。
 *
 * 项的键：preset（预设名）/ model / w:书名（开 / 关）/ r:正则 id（开 / 关）。
 * 美化（cardLook.ts 自己换、自己换回）和人设（酒馆自己的「连接到角色」）不走这里。
 */
import { t } from '../../i18n/i18n';
import { APP_NAME, charaFileName, ctx, currentCharacter, loaded, reloadChatSafe, saveSettings, settings, setWorldOn, toast, type Any, type Baseline, type EnvProfile } from '../../st/st';
import { markDeleted } from '../../st/store';
import { followed } from '../../core/cards';
import { migrateProfile, migrateWorlds, worldDefault, type WorldFacts } from '../../core/setup';
import { apiLabel, currentModel, modelLabel, modelsApply, presetBindsConnection, presetConnection, missedText, remembered, sameModel, setModel, setModelRules, withoutModelGuard, withoutPresetBinding, writePresetModel, type ModelChoice } from '../model';
import { updateSource } from '../sources';
import { openDrawer } from '../../shell/drawers';
import { archiveVersion, currentPresetName, presetApi, presetNames, switchPreset, worldNames } from '../cards/cards';
import { mark } from '../../st/perf';
import { readRegex, updateGlobalRegex } from '../../st/regexStore';


/**
 * 改酒馆里的预设、模型、全局世界书、全局正则，一次只做一件：进卡、离卡、在角色档案或全局工具箱里改，都排这一条队。
 * 不排队的话，换预设要几秒，这几秒里切了卡，两边会同时换：上一张卡的模型落到下一张卡上，还被当成全局的。
 * 队里的事（job）里不能再等另一件排队的事，会一直等下去。
 */
let turn: Promise<unknown> = Promise.resolve();
export function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const j = turn.then(job);
  turn = j.catch(() => {});
  return j;
}

export function globalWorlds(): string[] {
  return [...(loaded.worldInfo?.selected_world_info ?? [])];
}
export function globalRegex(): Any[] {
  return readRegex({ kind: 'global' }) ?? [];
}

// ------------------------------------------------------------- profile ---

/** 这张卡的本卡专用（读到旧格式就转成新格式并存回去）。 */
export function profileOf(avatar: string): EnvProfile | undefined {
  const s = settings();
  const p = s.profiles[avatar];
  if (!p) return undefined;
  // 酒馆的世界书 / 正则模块、角色列表没读到时不转：转的时候要知道现在开着哪些、哪本书是哪张卡的，读不到会转错
  if (!loaded.worldInfo || !loaded.regexEngine || !(ctx().characters ?? []).length) return p;
  let next = migrateProfile(p, { worldsOn: globalWorlds(), regex: globalRegex().map((r: Any) => ({ id: String(r.id), name: r.scriptName, on: !r.disabled })) });
  if (next.v !== 2) {
    const known = worldNames();
    const { worlds, attach } = migrateWorlds(next.worlds ?? {}, worldFacts(avatar), known.length ? new Set(known) : undefined);
    if (attach.length && findCharacter(avatar)) setAttached(avatar, [...attachedBooks(avatar), ...attach]);
    next = { ...next, v: 2 };
    if (Object.keys(worlds).length) next.worlds = worlds; else delete next.worlds;
  }
  if (next !== p) {
    if (profileEmpty(next)) { delete s.profiles[avatar]; markDeleted('profiles', avatar); saveSettings(); return undefined; }
    s.profiles[avatar] = { ...next, updatedAt: p.updatedAt ?? p.savedAt ?? new Date().toISOString() };
    saveSettings();
  }
  return s.profiles[avatar];
}

/** 所有卡的旧格式都转一遍（启动时调用；store 合并回来的旧格式，读的时候也会再转）。 */
export function migrateAll(): void {
  for (const avatar of Object.keys(settings().profiles)) profileOf(avatar);
  const s = settings() as unknown as Record<string, unknown>;
  // 两个开关去掉了：本卡专用的一定会换上
  if ('autoApplyEnv' in s || 'cardLook' in s) { delete s.autoApplyEnv; delete s.cardLook; saveSettings(); }
}

export function profileEmpty(p: EnvProfile): boolean {
  return !p.preset && !p.model && !p.theme && !Object.keys(p.worlds ?? {}).length && !Object.keys(p.regex ?? {}).length;
}

/** 这张卡哪些项是本卡专用（美化、人设除外）。 */
export function overriddenKeys(p: EnvProfile | undefined): string[] {
  if (!p) return [];
  return [
    ...(p.preset ? ['preset'] : []),
    ...(p.model ? ['model'] : []),
    ...Object.keys(p.worlds ?? {}).map((w) => `w:${w}`),
    ...Object.keys(p.regex ?? {}).map((id) => `r:${id}`),
  ];
}

function writeProfile(avatar: string, cardName: string, edit: (p: EnvProfile) => void): void {
  const s = settings();
  const p: EnvProfile = { ...(profileOf(avatar) ?? { cardName }) };
  if (p.worlds) p.worlds = { ...p.worlds };
  if (p.regex) p.regex = { ...p.regex };
  edit(p);
  p.cardName = cardName;
  p.v = 2;
  p.updatedAt = new Date().toISOString();
  if (p.worlds && !Object.keys(p.worlds).length) delete p.worlds;
  if (p.regex && !Object.keys(p.regex).length) delete p.regex;
  if (profileEmpty(p)) { delete s.profiles[avatar]; markDeleted('profiles', avatar); }
  else s.profiles[avatar] = p;
  saveSettings();
  archiveVersion.value++;
}

/** 把一项写进 / 移出这张卡的记录（value === undefined = 移出）。 */
function setProfileKey(p: EnvProfile, key: string, value: unknown): void {
  if (key === 'preset') { if (value === undefined) delete p.preset; else p.preset = { api: presetApi(), name: String(value) }; }
  else if (key === 'model') { if (value === undefined) delete p.model; else p.model = value as ModelChoice; }
  else if (key.startsWith('w:')) { const w = key.slice(2); p.worlds ??= {}; if (value === undefined) delete p.worlds[w]; else p.worlds[w] = !!value; }
  else if (key.startsWith('r:')) { const id = key.slice(2); p.regex ??= {}; if (value === undefined) delete p.regex[id]; else p.regex[id] = !!value; }
}

/** 本卡专用记录里这一项的值（预设返回名字）。 */
export function profileValue(p: EnvProfile, key: string): unknown {
  if (key === 'preset') return p.preset?.name;
  if (key === 'model') return p.model;
  if (key.startsWith('w:')) return p.worlds?.[key.slice(2)];
  if (key.startsWith('r:')) return p.regex?.[key.slice(2)];
  return undefined;
}

// ---------------------------------------------------------------- live ---

/** 现在酒馆里这一项是什么（正则不在了 = undefined）。 */
export function liveValue(key: string): unknown {
  if (key === 'preset') return currentPresetName();
  if (key === 'model') return remembered(currentModel());
  if (key.startsWith('w:')) return globalWorlds().includes(key.slice(2));
  if (key.startsWith('r:')) {
    const r = (loaded.regexEngine?.getScriptsByType?.(0) ?? []).find((x: Any) => String(x?.id) === key.slice(2)); // 一次问很多条，不走 globalRegex（它每次都整理一遍）
    return r ? !r.disabled : undefined;
  }
  return undefined;
}

export function sameValue(key: string, a: unknown, b: unknown): boolean {
  // 模型两边都是空的（换预设时酒馆把模型清空了）也算一样，不然记下的全局模型会被空值盖掉
  return key === 'model' ? (a == null && b == null) || sameModel(a as ModelChoice | null, b as ModelChoice | null) : a === b;
}

/**
 * 把几项换成给的值。先换预设（换预设可能顺带换模型，所以模型在后面），世界书用 /world，正则一次存好。
 * 预设总是在 withoutModelGuard 里换：这是工具箱要换的，不弹「模型被预设换掉了」。
 * `inChatLoad`：在酒馆换聊天的过程中（CHAT_CHANGED 里）调用，只改显示的正则要等聊天载入完再重画。
 * `quiet`：玩家自己在角色档案里换的，换预设顺带换掉模型时不弹提示。没带模型、也不是玩家换的，照常让「模型被预设换掉了」的提示把模型换回来。
 * `reload: false`：改了只改显示的正则也不重画聊天，调用的地方自己安排。
 * 返回换成功的项。
 */
export async function applyLive(changes: Record<string, unknown>, { inChatLoad = false, quiet = false, reload = true } = {}): Promise<string[]> {
  const done: string[] = [];
  const preset = changes.preset as string | undefined;
  const model = changes.model as ModelChoice | null | undefined;
  if (preset && preset !== currentPresetName() && presetNames().includes(preset)) {
    mark(`换预设「${preset}」开始`);
    const ok = model || quiet ? await withoutModelGuard(() => switchPreset(preset)) : await switchPreset(preset);
    mark(ok ? '换预设做完' : '换预设没换成');
    if (ok) done.push('preset');
  }
  if (model && !sameModel(model, currentModel())) {
    mark('换模型开始');
    const ok = await withoutModelGuard(() => setModel(model));
    mark(ok ? '换模型做完' : '换模型没换成');
    if (ok) done.push('model');
  }
  for (const [key, v] of Object.entries(changes)) {
    if (!key.startsWith('w:') || liveValue(key) === !!v) continue;
    await setWorldOn(key.slice(2), !!v);
    if (liveValue(key) === !!v) done.push(key);
  }
  const rx = Object.entries(changes).filter(([k, v]) => k.startsWith('r:') && liveValue(k) !== undefined && liveValue(k) !== !!v);
  if (rx.length) {
    const want = new Map(rx.map(([k, v]) => [k.slice(2), !v]));
    updateGlobalRegex((list) => list.map((r) => (want.has(String(r.id)) ? { ...r, disabled: want.get(String(r.id)) } : r)));
    done.push(...rx.map(([k]) => k));
    // 只改显示的正则要重画消息才看得到。酒馆正在换聊天时不能马上重画（各个监听者会跑两遍），等它载完
    const chatId = ctx().getCurrentChatId?.();
    if (reload && chatId && globalRegex().some((r: Any) => want.has(String(r.id)) && r.markdownOnly)) {
      if (!inChatLoad) await reloadChatSafe();
      else setTimeout(() => { if (ctx().getCurrentChatId?.() === chatId) void reloadChatSafe(); }, 1000);
    }
  }
  return done;
}

/**
 * 做一件酒馆会顺手换预设的事（导入预设），做完换回现在的预设。API 和模型一直不动。
 * 现在的预设可能是全局的，也可能是正在聊的卡专用的，换回同一个就行，不用动原值。
 */
export function keepPreset<T>(job: () => Promise<T>): Promise<T> {
  return inTurn(() => withoutPresetBinding(async () => {
    const preset = currentPresetName();
    try { return await job(); } finally { await applyLive({ preset }, { quiet: true }); }
  }));
}

// ------------------------------------------------------------ baseline ---

function baseline(): Baseline | undefined {
  return settings().baseline;
}

/** 这张卡换上、之后没在酒馆面板里改过的项。改过的算改了全局：全局就是现在的值，离卡不换回。 */
function heldItem(key: string): { before: unknown; after: unknown } | undefined {
  const it = baseline()?.items[key];
  return it && sameValue(key, liveValue(key), it.after) ? it : undefined;
}

/**
 * 进卡（或在角色档案里改）时：这几项原来是什么（before）记下来。同一张卡已经记过、还没被改过的项，原值不变。
 * after 先记成要换成的值，换完再用 settleBaseline 改成实际换成的。
 */
export function recordBaseline(avatar: string, targets: Record<string, unknown>): void {
  const s = settings();
  if (!Object.keys(targets).length) return;
  if (!s.baseline || s.baseline.avatar !== avatar) s.baseline = { avatar, items: {} };
  for (const [key, after] of Object.entries(targets)) {
    const old = heldItem(key);
    s.baseline.items[key] = { before: old ? old.before : liveValue(key), after };
  }
  saveSettings();
}

/** 世界书改了名：各张卡单独的启用、停用，和停用着、等离卡恢复的，都跟着换成新名字。 */
export function renameHeldWorld(from: string, to: string): void {
  for (const [avatar, p] of Object.entries(settings().profiles)) {
    const on = p.worlds?.[from];
    if (on !== undefined) writeProfile(avatar, p.cardName, (q) => { setProfileKey(q, `w:${from}`, undefined); setProfileKey(q, `w:${to}`, on); });
  }
  const items = baseline()?.items;
  if (!items?.[`w:${from}`]) return;
  items[`w:${to}`] = items[`w:${from}`];
  delete items[`w:${from}`];
  saveSettings();
}

/** 换完以后：没换成的项，after 改成现在实际的值（不然离卡时会把全局的值当成玩家改的，存进这张卡）。 */
export function settleBaseline(avatar: string, keys: string[], done: string[]): void {
  const b = baseline();
  if (!b || b.avatar !== avatar) return;
  for (const k of keys) if (!done.includes(k) && b.items[k]) b.items[k].after = liveValue(k);
  saveSettings();
}

/** 这一项还能不能换成这个值：已经删掉的预设、世界书、正则换不了。 */
function canBe(key: string, v: unknown): boolean {
  if (key === 'preset') return presetNames().includes(String(v));
  if (key.startsWith('w:')) return !v || worldNames().includes(key.slice(2));
  if (key.startsWith('r:')) return liveValue(key) !== undefined;
  return v != null;
}

/**
 * 这几项刚换回全局：换回去了的不用再记。没换成的（酒馆里还是这张卡换上的值）原值接着记着，离卡时再换；
 * 已经删掉的预设、书、正则换不回，也不记。
 */
function dropPaid(keys: string[]): void {
  const s = settings();
  const b = s.baseline;
  if (!b) return;
  for (const k of keys) {
    const it = heldItem(k);
    if (!it || sameValue(k, it.after, it.before) || !canBe(k, it.before)) delete b.items[k];
  }
  if (!Object.keys(b.items).length) delete s.baseline;
  saveSettings();
}

/**
 * 这张卡不再单独设这几项时，酒馆里该换成的值：一般就是全局的；绑在别的卡上的全局书，这张卡没单独设就仍然停用。
 * 调用前先改好这张卡的记录（writeProfile）。
 */
function withoutOwn(avatar: string, keys: string[]): Record<string, unknown> {
  return Object.fromEntries(keys.flatMap((k) => {
    const it = heldItem(k);
    return it ? [[k, k.startsWith('w:') ? !!cardUses(avatar, k) : it.before]] : [];
  }));
}
/** 换完以后：仍然停用着的全局书接着记原值，离卡时恢复；换回全局的不用再记。 */
function settleWorlds(to: Record<string, unknown>): void {
  const b = baseline();
  for (const [k, v] of Object.entries(to)) if (k.startsWith('w:') && b?.items[k] && liveValue(k) === v) b.items[k].after = v;
}

/** 上一张卡（不是 avatar 这张）换上、还没换回全局的项，各自该换回成什么。没有就是空的。 */
export function owed(avatar: string | null): Record<string, unknown> {
  const b = baseline();
  if (!b || b.avatar === avatar) return {};
  // 模型总要带上：换回全局预设时，酒馆的「预设绑定 API」会顺带把模型换成预设里存的。
  // 还收着的换回原值，玩家在酒馆里改过的就留着现在的（globalValue）
  return Object.fromEntries([...Object.keys(b.items).filter((k) => heldItem(k)), 'model'].map((k) => [k, globalValue(k)]));
}

/**
 * 换到这张卡（avatar = null：不在任何卡里，只换回全局）。上一张卡还没换回的项换回全局、这张卡要换的换上，合在一起只换一次。
 * `targets`：这张卡要换成的值。`mine`：这张卡要记原值的项（以后换回全局用），原值按全局算，不按酒馆现在的算。
 * 返回换成功的项。
 */
export async function moveTo(avatar: string | null, targets: Record<string, unknown> = {}, mine: string[] = [], opts: { inChatLoad?: boolean; quiet?: boolean } = {}): Promise<string[]> {
  const back = owed(avatar);
  const all = { ...back, ...targets };
  const s = settings();
  const items = Object.fromEntries(mine.map((k) => [k, { before: globalValue(k), after: k in all ? all[k] : liveValue(k) }]));
  const same = avatar !== null && s.baseline?.avatar === avatar;
  // 回首页时，没换回的还记在上一张卡名下
  const owner = avatar ?? s.baseline?.avatar;
  // 上一张卡换上、现在还没换回全局的项：原值接着记着，换回了才不记。中途刷新页面或者没换成，下次离卡再换（已经删掉的预设、书、正则不记）
  const record = () => {
    const unpaid = Object.keys(back).filter((k) => !(k in items) && canBe(k, back[k]) && !sameValue(k, liveValue(k), back[k]));
    const its = { ...Object.fromEntries(unpaid.map((k) => [k, { before: back[k], after: liveValue(k) }])), ...items };
    if (owner != null && Object.keys(its).length) s.baseline = { avatar: owner, items: its };
    else delete s.baseline;
    saveSettings();
  };
  if (same) { Object.assign(s.baseline!.items, items); saveSettings(); } else record();
  const done = await applyLive(all, opts);
  if (!same) record();
  if (avatar !== null) settleBaseline(avatar, mine, done);
  // 全局模型没换回去（手机慢、那个 API 没填密钥）：要说出来，不然上一张卡的模型就悄悄成了全局的
  warnIfModelMissed(back.model as ModelChoice | null | undefined);
  return done;
}

/** 给开着的卡换上这几项，记下原值（以后换回全局用）。返回换成功的项 */
export function wear(avatar: string, changes: Record<string, unknown>, opts: { quiet?: boolean } = {}): Promise<string[]> {
  return moveTo(avatar, changes, Object.keys(changes), opts);
}

// ------------------------------------------------- 角色档案里改的 ---

const isCurrent = (avatar: string) => String(currentCharacter()?.avatar ?? '') === avatar;
/** 刷新后停在首页，这张卡换上的项还留着：这时把一项改回全局要马上换，不然再进这张卡时，记录没了、酒馆里还是旧的 */
const isKept = (avatar: string) => !currentCharacter() && baseline()?.avatar === avatar;
/** 酒馆里现在用的是不是这张卡换上的：改回全局会马上换 */
export const inEffect = (avatar: string): boolean => isCurrent(avatar) || isKept(avatar);

/**
 * 在角色档案里改一项：value 是要用的值 → 存成本卡专用；null → 回到全局。
 * 正在聊的卡马上换；别的卡只改记录，下次进卡生效。
 * 选预设时，模型跟着换成这张卡的、或者这个预设推荐的（和进卡时一样）。
 */
export function setCardItem(avatar: string, cardName: string, key: string, value: unknown): Promise<void> {
  // 记录马上改（界面跟着变）；酒馆里的排队换，排到时这张卡已经不开着了就不换
  writeProfile(avatar, cardName, (p) => setProfileKey(p, key, value ?? undefined));
  return inTurn(() => applyCardItem(avatar, key, value));
}

async function applyCardItem(avatar: string, key: string, value: unknown): Promise<void> {
  if (value === null ? !inEffect(avatar) : !isCurrent(avatar)) return;
  if (value === null) {
    const b = baseline();
    const it = b?.avatar === avatar ? heldItem(key) : undefined;
    if (b && it) {
      const before = it.before;
      const changes: Record<string, unknown> = { [key]: before, ...withoutOwn(avatar, [key]) };
      // 模型按「角色卡专用 > 预设专用 > 全局」重新定：去掉预设或模型后可能还有另一个专用模型；都没有就换回原来的全局模型
      const m = key === 'preset' || key === 'model' ? modelFor(avatar, key === 'preset' ? String(before) : currentPresetName()) : undefined;
      if (m) { recordBaseline(avatar, { model: m }); changes.model = m; }
      // 换回全局预设：模型也说清楚是全局的，不让酒馆按预设里存的换
      else if (key === 'preset') changes.model = globalValue('model');
      const done = await applyLive(changes, { quiet: true });
      settleWorlds(changes);
      // 换成 m 的模型还归这张卡，接着记；别的换回去了才不记
      dropPaid(Object.keys(changes).filter((k) => !(k === 'model' && m)));
      if (m) settleBaseline(avatar, ['model'], done);
      warnIfModelMissed(changes.model as ModelChoice | null | undefined);
    }
    return;
  }
  const changes: Record<string, unknown> = { [key]: key === 'model' ? concrete(value as ModelChoice) : value };
  // 换预设时模型跟着换成这张卡的或这个预设专用的，也记原值，离卡换回全局模型
  const m = key === 'preset' ? modelFor(avatar, String(value)) : undefined;
  if (m) changes.model = m;
  // 这个预设没绑定模型：换回全局模型，不然上一个预设绑定的会留着，酒馆也可能按预设里存的换
  // 全局模型是空的（自定义 API 没填模型名）：没有可换回的，原来的记录留着
  const back = key === 'preset' && !m && modelsApply() && globalValue('model') != null;
  if (back) changes.model = globalValue('model');
  await wear(avatar, changes, { quiet: true });
  if (back) dropPaid(['model']);
  warnIfModelMissed(changes.model as ModelChoice | undefined);
}

/** 在角色档案里换模型没换成（多半是那个 API 还没填密钥）：要说出来，不然看着像换好了 */
function warnIfModelMissed(m: ModelChoice | null | undefined): void {
  if (!m || sameModel(currentModel(), m)) return;
  toast('warning', missedText(m), t('模型'), { onclick: () => openDrawer('api') });
}

/**
 * 「让所有卡都用「X」」：现在的值变成全局，这张卡不再单独记这一项。只在正在聊、而且现在用的就是 X 时能用。
 * 返回撤销。
 */
export function makeGlobal(avatar: string, cardName: string, key: string): () => Promise<void> {
  const prev = profileOf(avatar);
  const prevValue = prev ? profileValue(prev, key) : undefined;
  const b = baseline();
  const prevItem = b?.avatar === avatar ? b.items[key] : undefined;
  writeProfile(avatar, cardName, (p) => setProfileKey(p, key, undefined));
  if (prevItem) { delete b!.items[key]; saveSettings(); }
  return async () => {
    writeProfile(avatar, cardName, (p) => setProfileKey(p, key, prevValue));
    if (prevItem && isCurrent(avatar)) {
      const st = settings();
      if (!st.baseline || st.baseline.avatar !== avatar) st.baseline = { avatar, items: {} };
      st.baseline.items[key] = prevItem;
      saveSettings();
    }
  };
}

/** 全局现在是什么：这张卡换上、还没改过的项用原值（那是进卡前的全局），其余就是酒馆现在的。 */
export function globalValue(key: string): unknown {
  const it = heldItem(key);
  return it ? it.before : liveValue(key);
}

/** 正在聊的卡专用了这一项（全局先收起来了）时，返回这张卡的名字；否则 null。 */
export function heldByCard(key: string): string | null {
  const b = baseline();
  return b && heldItem(key) && isCurrent(b.avatar) ? String(currentCharacter()?.name ?? '') : null;
}

/** 正在聊的卡用着自己绑定的 API。只绑定了模型、API 跟随全局的不算：全局换了，它也跟着换 */
export const holdsApi = (): boolean => heldByCard('model') !== null && !modelFor(baseline()?.avatar, currentPresetName())?.follow;
/** 正在聊的卡用着的是别的 API，不是这一份 */
export const holdsOther = (id: string): boolean => holdsApi() && modelFor(baseline()?.avatar, currentPresetName())?.profile !== id;

/**
 * 全局工具箱里换全局：这一项收起了原值（baseline）时，原值改成新的，离卡时换回的就是它；
 * 正在聊的卡专用了这一项时，这张卡继续用自己的，否则直接换上。
 * 刷新页面后停在首页时，上一张卡的原值还收着（回到那张卡不用换），这时也要改原值，不然进出卡会换回旧的。
 */
export function setGlobal(key: string, value: unknown): Promise<void> {
  return inTurn(() => setGlobalNow(key, value));
}

/** 一次改好几项（世界书、正则）：和 setGlobal 一样，但只存一次、只重画一次聊天。 */
export function setGlobalMany(keys: string[], value: boolean, opts: { reload?: boolean } = {}): Promise<void> {
  return inTurn(async () => {
    const live: string[] = [];
    for (const key of keys) { const it = heldItem(key); if (it && heldByCard(key) !== null) it.before = value; else live.push(key); }
    if (live.length) await applyLive(Object.fromEntries(live.map((k) => [k, value])), opts);
    for (const key of live) { const now = heldItem(key); if (now) now.before = liveValue(key); }
    saveSettings();
    archiveVersion.value++;
  });
}

async function setGlobalNow(key: string, value: unknown): Promise<void> {
  const b = baseline();
  const it = heldItem(key);
  if (it && heldByCard(key) !== null) {
    it.before = value;
    // 绑在别的卡上的书：全局开关变了，这张卡里该开该关也可能跟着变（「只给「X」用」会先删掉这张卡的记录）
    if (key.startsWith('w:')) {
      const to = { [key]: !!cardUses(b!.avatar, key) };
      await applyLive(to);
      settleWorlds(to);
    }
    saveSettings();
    // 正在聊的卡只定了模型、API 跟随全局：全局换了 API，它也跟着换
    const m = key === 'model' ? modelFor(b!.avatar, currentPresetName()) : undefined;
    if (m?.follow) { await wear(b!.avatar, { model: m }, { quiet: true }); warnIfModelMissed(m); }
    archiveVersion.value++;
    return;
  }
  const modelWas = currentModel();
  if (key === 'preset') await switchPreset(String(value));
  else await applyLive({ [key]: value });
  // 换成的值碰巧和那张卡换上的一样（还算收着）：原值记成它，不然离卡会换回旧的全局。换预设时酒馆顺带换了模型的，模型也一样
  if (b) {
    const now = heldItem(key);
    if (now) now.before = liveValue(key);
    const m = key === 'preset' && !sameModel(modelWas, currentModel()) ? heldItem('model') : undefined;
    if (m) m.before = liveValue('model');
    saveSettings();
  }
  archiveVersion.value++;
}

/** 刷新页面后停在首页：上一张卡收着这一项的原值（还没换回，回到那张卡不用换）时，返回那张卡的名字；否则 null。 */
export function keptForCard(key: string): string | null {
  const b = baseline();
  if (!b || !heldItem(key) || isCurrent(b.avatar)) return null;
  return String(findCharacter(b.avatar)?.name ?? '');
}

/**
 * 预设专用模型：预设文件里存的 API 和模型（酒馆保存预设时顺手存进去的）。只在酒馆开着「将预设与 API 配置绑定」时算数，
 * 关着时酒馆换预设不换模型，工具箱也不换。没有是 null。
 */
export function presetModel(name: string): ModelChoice | null {
  if (!presetBindsConnection()) return null;
  const m = presetConnection(name);
  return m?.model ? m : null;
}

/**
 * 进这张卡、用这个预设时该换成的模型：角色卡专用模型 > 预设专用模型。都没有是 undefined（不换，用全局模型，
 * 也就是 API 面板里选的）。
 */
export function modelFor(avatar: string | undefined, preset: string): ModelChoice | undefined {
  const m = (avatar ? profileOf(avatar)?.model : undefined) ?? presetModel(preset) ?? undefined;
  return m && concrete(m);
}
/** 绑定里写着「API 跟随全局」的，换成现在全局的那个 API */
export const concrete = (m: ModelChoice): ModelChoice => (m.follow ? followed(m, globalValue('model') as ModelChoice | null) : m);

setModelRules({ cardOwn: () => modelHolder() === 'card', global: () => globalValue('model') as ModelChoice | null, turn: inTurn, open: () => openDrawer('api') });

/** 正在聊的卡现在不用全局模型：用自己的（'card'）或预设专用模型（'preset'）。不是就 null。 */
export function modelHolder(): 'card' | 'preset' | null {
  const ch = currentCharacter();
  if (!ch) return null;
  if (profileOf(String(ch.avatar))?.model) return 'card';
  return presetModel(currentPresetName()) ? 'preset' : null;
}

/**
 * 改预设专用模型（写进预设文件，null = 不指定）。是正在用的预设、正在聊的卡又没设专用模型时，马上换上：
 * 换上的记原值（离卡换回全局模型）；去掉的换回原值。
 * 返回存没存成。
 */
export async function setPresetModel(name: string, m: ModelChoice | null): Promise<boolean> {
  // 预设文件里要写模型才算绑定：空着存进去，原来的模型就没了
  if (m && !m.model) { toast('warning', t('请先给「{name}」选择模型，再绑定预设。', { name: apiLabel(m) || m.source }), APP_NAME); return false; }
  const ok = await writePresetModel(name, m);
  if (ok) updateSource('preset', name, { api: m?.follow ? { profile: '', source: m.source, model: m.model, follow: true } : m?.profile ? { profile: m.profile, source: m.source, model: m.model } : undefined });
  archiveVersion.value++;
  if (!ok) { toast('error', t('没能改预设「{name}」绑定的模型。刷新页面后再试一次。', { name }), APP_NAME); return false; }
  // 没开卡（首页）时不换：预设专用模型是进卡时才用的，这时换就成了改全局模型。
  // 酒馆关着「将预设与 API 配置绑定」时也不换：这时预设专用模型不生效（界面上也这么写）
  await inTurn(async () => {
    const avatar = String(currentCharacter()?.avatar ?? '');
    if (!(modelsApply() && presetBindsConnection() && avatar && name === currentPresetName() && modelHolder() !== 'card')) return;
    if (m) { const to = concrete(m); await wear(avatar, { model: to }); warnIfModelMissed(to); }
    else {
      const b = baseline();
      const held = b?.avatar === avatar ? heldItem('model') : undefined;
      if (held) {
        await applyLive({ model: held.before });
        dropPaid(['model']);
        warnIfModelMissed(held.before as ModelChoice | null | undefined);
      }
    }
  });
  return true;
}

/**
 * 以前在工具箱里给预设记的「推荐模型」写进预设文件，变成预设专用模型，然后删掉旧记录（只做一次，写不进去的下次再试）。
 */
export async function migratePresetModels(): Promise<void> {
  const names = new Set(presetNames());
  for (const [name, rec] of Object.entries(settings().presetInfo ?? {})) {
    if (!rec.model || !names.has(name)) continue;
    if (await writePresetModel(name, rec.model)) updateSource('preset', name, { model: undefined });
  }
}

/**
 * 全局工具箱里换全局模型（就是 API 面板里的模型）。正在聊的卡用自己的模型时只改收起来的全局，离开这张卡后换上；
 * 否则马上换。
 */
export async function setGlobalModel(m: ModelChoice): Promise<void> {
  await setGlobal('model', m);
  if (heldByCard('model') === null) warnIfModelMissed(m);
}

/**
 * 0.6.52 的全局模型是工具箱另记的一份，现在全局模型就是 API 面板里的。升级时换上一次，删掉旧记录。
 * 现在的预设有专用模型时不换（以前的规则里预设专用模型也排在前面）。
 */
export function migrateGlobalModel(): Promise<void> {
  return inTurn(async () => {
    const s = settings();
    const m = s.globalModel;
    // 现在不是聊天补全：留着，换回聊天补全后再换
    if (!m || !modelsApply()) return;
    delete s.globalModel;
    saveSettings();
    if (presetModel(String(globalValue('preset') ?? currentPresetName()))) return;
    await setGlobalNow('model', m);
    if (heldByCard('model') === null) warnIfModelMissed(m);
  });
}

/** 「改回全局」：这张卡的本卡专用全部去掉（美化、人设由调用方一起处理）。返回撤销。 */
export async function revertCard(avatar: string): Promise<() => Promise<void>> {
  const s = settings();
  const prev = s.profiles[avatar] ? structuredClone(s.profiles[avatar]) : undefined;
  const b = baseline();
  const prevBase = b?.avatar === avatar ? structuredClone(b) : undefined;
  delete s.profiles[avatar];
  markDeleted('profiles', avatar);
  saveSettings();
  await inTurn(async () => {
    // 排到时已经离开这张卡：离卡时换回过了
    const now = baseline();
    if (!now || now.avatar !== avatar || !inEffect(avatar)) return;
    const keys = Object.keys(now.items);
    const to = withoutOwn(avatar, keys);
    await applyLive(to);
    settleWorlds(to);
    dropPaid(keys);
  });
  archiveVersion.value++;
  return async () => {
    if (prev) { s.profiles[avatar] = { ...prev, updatedAt: new Date().toISOString() }; saveSettings(); archiveVersion.value++; }
    await inTurn(async () => {
      if (!prevBase || !isCurrent(avatar)) return;
      s.baseline = prevBase;
      saveSettings();
      await applyLive(Object.fromEntries(Object.entries(prevBase.items).map(([k, v]) => [k, v.after])));
    });
  };
}

/** 显示名：正则 id → 名字。 */
export function regexName(id: string): string {
  const r = globalRegex().find((x: Any) => String(x.id) === id);
  return r?.scriptName || t('(未命名正则)');
}

// ------------------------------------------- 世界书属于哪张卡、附加世界书 ---

function findCharacter(avatar: string): Any | undefined {
  return (ctx().characters ?? []).find((c: Any) => c.avatar === avatar);
}

/** 挂在这张卡上的附加世界书（酒馆「附加世界书」）。 */
export function attachedBooks(avatar: string): string[] {
  const e = (loaded.worldInfo?.world_info?.charLore ?? []).find((x: Any) => x.name === charaFileName(avatar));
  return [...(e?.extraBooks ?? [])];
}

/** 改这张卡的附加世界书。不用酒馆的 charSetAuxWorlds：正在新建角色时它会改到那个还没存的新角色上。写法和它一样。 */
function setAttached(avatar: string, books: string[]): void {
  const file = charaFileName(avatar);
  const next = [...new Set(books.filter(Boolean))];
  const wi = loaded.worldInfo;
  {
    const lore: Any[] = wi?.world_info?.charLore ?? [];
    const i = lore.findIndex((e) => e.name === file);
    if (!next.length) { if (i !== -1) lore.splice(i, 1); }
    else if (i === -1) lore.push({ name: file, extraBooks: next });
    else lore[i] = { ...lore[i], extraBooks: next };
    if (wi?.world_info) wi.world_info.charLore = lore;
    ctx().saveSettingsDebounced?.();
  }
  archiveVersion.value++;
}

export function attachBook(avatar: string, book: string): void {
  setAttached(avatar, [...attachedBooks(avatar), book]);
}
export function detachBook(avatar: string, book: string): void {
  setAttached(avatar, attachedBooks(avatar).filter((b) => b !== book));
}

/** 这张卡自己的书：自带的 + 附加的。 */
export function ownBooks(avatar: string): Set<string> {
  const out = new Set(attachedBooks(avatar));
  const w = findCharacter(avatar)?.data?.extensions?.world;
  if (w) out.add(w);
  return out;
}

/** 书名 → 用它的别的卡的名字（自带或附加；不含这张卡）。 */
export const bookOwners = (avatar: string): Map<string, string> => new Map([...bookOwnerCards(avatar)].map(([book, ch]) => [book, ch.name]));

/** 同上，给的是那张卡：同名的卡要靠它分清头像 */
export function bookOwnerCards(avatar: string): Map<string, Any> {
  const out = new Map<string, Any>();
  const chars: Any[] = ctx().characters ?? [];
  for (const ch of chars) {
    if (ch.avatar === avatar) continue;
    const w = ch.data?.extensions?.world;
    if (w && !out.has(w)) out.set(w, ch);
  }
  const lore: Any[] = loaded.worldInfo?.world_info?.charLore ?? [];
  // 先按文件名排好再查：卡和附加记录都有几千条时，一条条找要大半秒
  const byFile = new Map<string, Any>();
  if (lore.length) for (const c of chars) { const f = charaFileName(c.avatar); if (!byFile.has(f)) byFile.set(f, c); }
  for (const e of lore) {
    if (e.name === charaFileName(avatar)) continue;
    const ch = byFile.get(e.name);
    if (!ch) continue;
    for (const b of e.extraBooks ?? []) if (!out.has(b)) out.set(b, ch);
  }
  return out;
}

/** 真正的全局世界书：正在聊的卡换掉的，按进卡前的算；之后在酒馆面板里又改过的、已经删掉的书，按现在的算。 */
export function trueGlobalWorlds(): string[] {
  const out = new Set(globalWorlds());
  const b = baseline();
  if (b) for (const [k, v] of Object.entries(b.items)) if (k.startsWith('w:') && heldItem(k) && canBe(k, v.before)) { if (v.before) out.add(k.slice(2)); else out.delete(k.slice(2)); }
  return [...out];
}

export function worldFacts(avatar: string): WorldFacts {
  return { global: new Set(trueGlobalWorlds()), others: new Set(bookOwners(avatar).keys()), mine: ownBooks(avatar) };
}


/**
 * 这张卡没单独设时，全局书 / 全局正则开不开（undefined = 正则不在了）。
 * 世界书：全局的开，别的卡的书停用。正则：跟全局。
 */
export function cardDefault(avatar: string, key: string): boolean | undefined {
  if (key.startsWith('w:')) return worldDefault(key.slice(2), worldFacts(avatar));
  if (key.startsWith('r:')) {
    const g = globalValue(key);
    return g === undefined ? undefined : !!g;
  }
  return undefined;
}

/** 这张卡现在用不用这本全局书 / 这条全局正则（单独设了的照它，没设的按默认）。 */
export function cardUses(avatar: string, key: string): boolean | undefined {
  const p = profileOf(avatar);
  const own = p ? profileValue(p, key) : undefined;
  return own === undefined ? cardDefault(avatar, key) : !!own;
}

/** 角色档案里点「停用 / 启用」：和默认一样就删掉这张卡的记录，不一样就记下。 */
export async function setCardUse(avatar: string, cardName: string, key: string, on: boolean): Promise<void> {
  await setCardItem(avatar, cardName, key, cardDefault(avatar, key) === on ? null : on);
}

/**
 * 一次开关几条全局正则，只对这张卡：聊天最多重画一次。和 setCardUse 一样，和全局相同的不记。
 * 记录马上改；轮到时照那时的记录换，没记的跟全局。排队时全局改了、记录又改了、正则删了，都以最后的为准。
 */
export function setCardRegex(avatar: string, cardName: string, ids: string[], on: boolean): Promise<void> {
  const keys = ids.map((id) => `r:${id}`);
  writeProfile(avatar, cardName, (p) => { for (const k of keys) setProfileKey(p, k, cardDefault(avatar, k) === on ? undefined : on); });
  return inTurn(async () => {
    if (!inEffect(avatar)) return;
    const p = profileOf(avatar);
    const own = keys.filter((k) => p && profileValue(p, k) !== undefined), same = keys.filter((k) => !own.includes(k));
    // 停在首页时只换回全局；只给这张卡用的，进卡时再换
    const now = (isCurrent(avatar) ? keys : same).filter((k) => cardUses(avatar, k) !== undefined);
    await moveTo(avatar, Object.fromEntries(now.map((k) => [k, cardUses(avatar, k)])), now.filter((k) => own.includes(k)), { quiet: true });
    dropPaid(same);
  });
}

/**
 * 「只给「X」用」：这本书从全局拿掉（它本来就绑在那张卡上），各卡关于这本书的记录一起删。返回撤销。
 */
export async function keepForOwner(book: string): Promise<() => Promise<void>> {
  const key = `w:${book}`;
  const s = settings();
  const prev: [string, string, boolean][] = [];
  for (const [avatar, p] of Object.entries(s.profiles)) {
    if (p.worlds && book in p.worlds) {
      prev.push([avatar, p.cardName, p.worlds[book]]);
      writeProfile(avatar, p.cardName, (q) => setProfileKey(q, key, undefined));
    }
  }
  await setGlobal(key, false);
  return async () => {
    for (const [avatar, name, v] of prev) writeProfile(avatar, name, (q) => setProfileKey(q, key, v));
    await setGlobal(key, true);
  };
}
