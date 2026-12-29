/**
 * 红鸟版预设面板和酒馆之间的一层：读写的都是酒馆自己那份提示词、顺序和参数，不另存一份。
 * 参数改的是酒馆面板里的输入框（发它自己的事件），条目改的是酒馆的 promptManager。
 *
 * 分组是柏宝箱的格式，存在预设里（extensions.baibaiToolkit.presetPromptGroups）。同一时间只有一方能改：
 * 装着柏宝箱：它自己记着一份，直接写会被它盖掉，所以点它自己的按钮（元素还在，只是藏着）。
 * 没装：我们直接改预设里的，并且让关掉的组真的不发送（offByGroup）。
 */
import { signal } from '@preact/signals';
import { askText, ctx, loaded, toast, type Any } from '../st/st';
import { t } from '../i18n/i18n';
import { currentPresetName } from '../tools/cards/cards';
import { withoutPresetBinding } from '../tools/model';
import { regexJob } from '../st/regexStore';
import { offByGroup, presetChanges, readGroups, type Changes, type Group, type Groups, type OrderEntry, type Prompt } from './model';

/** 数据变了就 +1，界面重新读 */
export const psTick = signal(0);
export const bump = (): void => { psTick.value++; };

export const pm = (): Any => loaded.openai?.promptManager;
export const oai = (): Any => loaded.openai?.oai_settings;
/** 只有 Chat Completion 有这套提示词；其他 API 用酒馆原来的面板 */
export const isChatApi = (): boolean => ctx().mainApi === 'openai';
export const ready = (): boolean => isChatApi() && !!pm()?.serviceSettings && !!pm()?.activeCharacter && Array.isArray(oai()?.prompts);

export const prompts = (): Prompt[] => (oai()?.prompts ?? []).filter(Boolean);
export const promptOf = (id: string): Prompt | null => pm()?.getPromptById?.(id) ?? null;
export function order(): OrderEntry[] {
  const m = pm();
  return m?.activeCharacter ? m.getPromptOrderForCharacter(m.activeCharacter) ?? [] : [];
}

let drawTimer: ReturnType<typeof setTimeout> | undefined;
/** 改完：酒馆存设置、过一会儿重画它自己的列表并重算 Token（连着改只算一次） */
export function changed(wait = 400): void {
  bump();
  void pm()?.saveServiceSettings?.();
  clearTimeout(drawTimer);
  drawTimer = setTimeout(() => pm()?.render?.(), wait);
}

// —— 条目 ——

export const canToggle = (p: Prompt): boolean => pm()?.isPromptToggleAllowed?.(p) !== false;
/** 聊天记录、对话示例的身份和位置改了也没用（酒馆不让改） */
export const canPlace = (p: Prompt): boolean => pm()?.isPromptEditAllowed?.(p) !== false;
/** 内置的和自动填内容的不能删，只能关 */
export const canDelete = (p: Prompt): boolean => !p.system_prompt && !p.marker;

export function setOn(ids: string[], on: boolean): void {
  const list = order();
  for (const id of ids) {
    const p = promptOf(id);
    if (!p || !canToggle(p)) continue;
    const e = list.find((x) => x.identifier === id);
    if (e) e.enabled = on;
    else if (on) list.push({ identifier: id, enabled: true });
  }
  changed();
}

/**
 * 要改的提示词列表。先换成新的一份：预设里没写提示词时，酒馆直接用它那份默认列表，改了会带到别的预设里。
 */
const ownPrompts = (): Prompt[] => (oai().prompts = [...oai().prompts]);

export function editPrompt(p: Prompt, patch: Partial<Prompt>, typing = false): void {
  // 条目也换成新的一份再改：缺的内置条目，酒馆放进来的同样是它那份默认值本身
  const all = ownPrompts();
  const i = all.findIndex((x) => x?.identifier === p.identifier);
  if (i < 0) return;
  const next = { ...all[i], ...patch };
  all[i] = next;
  if (['main', 'nsfw', 'jailbreak'].includes(p.identifier)) pm()?.updateQuickEdit?.(p.identifier, next);
  changed(typing ? 1200 : 400);
}

export function addPrompt(from?: Prompt): string {
  const m = pm();
  const id = String(m.getUuidv4());
  const base = from ? structuredClone(from) : { name: t('新提示词'), role: 'system', content: '' };
  ownPrompts();
  m.addPrompt({ ...base, identifier: id, system_prompt: false, marker: false }, id);
  const list = order();
  const at = from ? list.findIndex((e) => e.identifier === from.identifier) : -1;
  const g = from && groups().prompts[from.identifier]?.groupId;
  // 复制的放在同一个分组里。分组归柏宝箱管时放不进去：原来那组关着的话，复制的也先关着，不能突然发出去
  const mute = !!g && !canEditGroups() && offByGroup(groups()).has(from.identifier);
  list.splice(at < 0 ? list.length : at + 1, 0, { identifier: id, enabled: from ? !!list[at]?.enabled && !mute : true });
  if (g && canEditGroups()) writeGroups((x) => { x.prompts[id] = { groupId: g }; });
  changed();
  return id;
}

/** 从现在的设置里拿掉（点「保存到预设」才写进预设文件），给一次撤销 */
export function removePrompts(ids: string[]): void {
  const all = ownPrompts();
  const gone = ids.map(promptOf).filter((p): p is Prompt => !!p && canDelete(p));
  if (!gone.length) return;
  const name = currentPresetName();
  const wasOrder = order().map((e) => ({ ...e }));
  const wasAt = new Map(gone.map((p) => [p.identifier, all.indexOf(p)]));
  const wasGroup = { ...groups().prompts };
  const drop = new Set(gone.map((p) => p.identifier));
  for (const list of [all, order()] as { identifier: string }[][]) for (let i = list.length - 1; i >= 0; i--) if (drop.has(list[i]?.identifier)) list.splice(i, 1);
  changed();
  let undone = false;
  toast('success', gone.length === 1 ? t('已删除「{name}」。点这里撤销。', { name: gone[0].name || t('（没有名字）') }) : t('已删除 {n} 条提示词。点这里撤销。', { n: gone.length }), t('预设'), {
    timeOut: 15000, extendedTimeOut: 8000,
    onclick: () => {
      if (undone) return;
      undone = true;
      if (currentPresetName() !== name) { toast('warning', t('已经换了预设，没有恢复。没点过「保存到预设」的话，换回「{name}」就能看到删掉的提示词。', { name })); return; }
      const now = oai().prompts as Prompt[];
      // 中间点过「还原」的话已经回来了，不再动它
      const back = gone.filter((p) => !promptOf(p.identifier));
      for (const p of [...back].sort((a, b) => wasAt.get(a.identifier)! - wasAt.get(b.identifier)!)) now.splice(Math.min(now.length, wasAt.get(p.identifier)!), 0, p);
      const list = order();
      for (const p of back) {
        const i = wasOrder.findIndex((e) => e.identifier === p.identifier);
        if (i < 0 || list.some((e) => e.identifier === p.identifier)) continue;
        // 放回原来排在它前面的那条后面
        let at = 0;
        for (let k = i - 1; k >= 0; k--) { const j = list.findIndex((e) => e.identifier === wasOrder[k].identifier); if (j >= 0) { at = j + 1; break; } }
        list.splice(at, 0, wasOrder[i]);
      }
      if (!canEditGroups()) {
        // 柏宝箱已经忘了它属于哪一组：原来那组关着的话先关上，不能因为撤销就发出去
        const lost = back.filter((p) => wasGroup[p.identifier]);
        const off = new Set(groups().groups.filter((x) => x.enabled === false).map((x) => x.id));
        for (const p of lost) if (off.has(wasGroup[p.identifier].groupId)) { const e = list.find((x) => x.identifier === p.identifier); if (e) e.enabled = false; }
        if (lost.length) toast('info', t('已恢复，但没有回到原来的分组。请在「原版界面」里移回去。'), t('预设'));
      } else writeGroups((g) => { for (const p of back) if (wasGroup[p.identifier] && g.groups.some((x) => x.id === wasGroup[p.identifier].groupId)) g.prompts[p.identifier] = wasGroup[p.identifier]; });
      changed();
    },
  });
}

/** 按新的先后重排；不在 ids 里的留在最后 */
export function reorder(ids: string[]): void {
  const list = order();
  const by = new Map(list.map((e) => [e.identifier, e]));
  const next = ids.map((id) => by.get(id)).filter((e): e is OrderEntry => !!e);
  const seen = new Set(next);
  list.splice(0, list.length, ...next, ...list.filter((e) => !seen.has(e)));
  changed();
}

const DEFAULT_NAMES: Record<string, string> = { main: 'Main Prompt', nsfw: 'Auxiliary Prompt', jailbreak: 'Post-History Instructions', enhanceDefinitions: 'Enhance Definitions' };
export const defaultText = (id: string): string | undefined => (id in DEFAULT_NAMES ? pm()?.configuration?.defaultPrompts?.[id] : undefined);

/** 酒馆最近一次拼出来的内容（发送时，或改了预设后重算 Token 时）。没算过、不发送是 null */
export function sentText(id: string): string | null {
  const m = pm()?.messages;
  if (!m?.hasItemWithIdentifier?.(id)) return null;
  const it = m.getItemByIdentifier(id);
  const list: Any[] = it?.getCollection?.() ?? [it];
  return list.map((x) => (typeof x?.content === 'string' ? x.content : Array.isArray(x?.content) ? x.content.map((c: Any) => c?.text ?? '').join('\n') : '')).filter(Boolean).join('\n\n');
}
export const overridden = (id: string): boolean => !!pm()?.overriddenPrompts?.includes?.(id);
export const tokens = (id: string): number => Number(pm()?.tokenHandler?.getCounts?.()[id] ?? 0) || 0;
export const totalTokens = (): number => Number(pm()?.tokenUsage ?? 0) || 0;
/** 聊天记录只剩很少的位置（和酒馆提醒的条件一样）：没有提醒时是 null */
export function squeezed(): 'warn' | 'danger' | null {
  const m = pm(), s = oai();
  if (!m?.tokenUsage || !s) return null;
  const c = m.configuration ?? {};
  const h = tokens('chatHistory');
  if (m.tokenUsage <= (s.openai_max_context - s.openai_max_tokens) * 0.8) return null;
  return h <= (c.dangerTokenThreshold ?? 500) ? 'danger' : h <= (c.warningTokenThreshold ?? 1500) ? 'warn' : null;
}

// —— 分组 ——

const FIELD = 'presetPromptGroups';
export const rawGroups = (ext: unknown): unknown => (ext as Any)?.baibaiToolkit?.[FIELD];
export const groups = (): Groups => readGroups(rawGroups(oai()?.extensions));

/** 柏宝箱的预设分组开着（它接管了发送时跳过关掉的组） */
export const toolkitOn = (): boolean => !!pm()?.getPromptCollection?.__baiBaiToolkitOriginalGetPromptCollection || !!document.querySelector('#completion_prompt_manager .bai-bai-preset-group');
export const canEditGroups = (): boolean => !toolkitOn();

export function writeGroups(fn: (g: Groups) => void): void {
  const s = oai();
  s.extensions ??= {};
  s.extensions.baibaiToolkit ??= {};
  const g = readGroups(s.extensions.baibaiToolkit[FIELD]);
  fn(g);
  g.groups.forEach((x, i) => { x.order = i; x.collapsed ??= true; });
  s.extensions.baibaiToolkit[FIELD] = g;
  gate();
}

function toolkitButton(id: string, sel: string): HTMLElement | null {
  const li = [...document.querySelectorAll<HTMLElement>('#completion_prompt_manager .bai-bai-preset-group')].find((x) => x.dataset.presetGroupId === id);
  return li?.querySelector<HTMLElement>(`.bai-bai-preset-group-header ${sel}`) ?? null;
}
const noToolkit = () => toast('error', t('柏宝箱没有响应。请点「原版界面」，在那里改这个分组。'), t('预设'));

export function toggleGroup(g: Group, on: boolean): void {
  if (canEditGroups()) { writeGroups((x) => { const it = x.groups.find((y) => y.id === g.id); if (it) it.enabled = on; }); changed(); return; }
  if ((groups().groups.find((x) => x.id === g.id)?.enabled !== false) === on) { bump(); return; }
  toolkitButton(g.id, '.bai-bai-preset-group-enable-toggle')?.click();
  setTimeout(() => {
    if ((groups().groups.find((x) => x.id === g.id)?.enabled !== false) !== on) noToolkit();
    changed();
  }, 60);
}

/** 重命名、解散：柏宝箱自己弹窗问，弹窗关了以后重新读 */
export function toolkitGroupAct(g: Group, act: 'rename' | 'dissolve'): void {
  const b = toolkitButton(g.id, act === 'rename' ? '.fa-pencil' : '.fa-trash');
  if (!b) { noToolkit(); return; }
  b.click();
  const was = JSON.stringify(groups());
  let n = 0;
  const timer = setInterval(() => { if (JSON.stringify(groups()) !== was) { clearInterval(timer); bump(); } else if (++n > 600) clearInterval(timer); }, 200);
}

export const newGroupId = (): string => `group-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/** 红鸟版界面开着才管（在原版界面里看不到分组，不能悄悄少发） */
let gateOn: () => boolean = () => false;
/** 组的开关现在起不起作用：红鸟版在管，或者柏宝箱在管 */
export const groupsLive = (): boolean => gateOn() || toolkitOn();
export function setGate(on: () => boolean): void { gateOn = on; gate(); }

/** 没装柏宝箱时：关掉的组整组不发送，每一条自己的开关不动。
 * 酒馆发送时问两次开没开：收集条目时读顺序表，之后补角色描述、世界书、角色卡自带的主提示词时再问 isPromptDisabledForActiveCharacter。两处都要管。
 */
export function gate(): void {
  const m = pm();
  if (!m || m.getPromptCollection?.__rbtGate || toolkitOn() || !gateOn()) return;
  const offNow = () => (gateOn() && !toolkitOn() ? offByGroup(groups()) : null);
  const original = m.getPromptCollection;
  const wrapped = function (this: Any, ...args: unknown[]) {
    const off = offNow();
    const held = off?.size ? order().filter((e) => e.enabled && off.has(e.identifier)) : [];
    held.forEach((e) => { e.enabled = false; });
    try { return original.apply(this, args); } finally { held.forEach((e) => { e.enabled = true; }); }
  };
  (wrapped as Any).__rbtGate = true;
  m.getPromptCollection = wrapped;
  const disabled = m.isPromptDisabledForActiveCharacter;
  if (disabled) m.isPromptDisabledForActiveCharacter = function (this: Any, id: string) { return disabled.call(this, id) || !!offNow()?.has(id); };
}

// —— 预设文件 ——

/**
 * 预设文件里没写的项（旧预设常缺几项）没法和文件比，记下刚换上这个预设时的样子来比。
 * 刷新页面后重新记，所以这几项刷新前没保存的改动看不出来。
 */
let base: { name: string; now: Record<string, unknown> } | null = null;
const live = (): Record<string, unknown> => Object.fromEntries(Object.entries<Any>(loaded.openai?.settingsToUpdate ?? {}).map(([key, [, setting]]) => [key, oai()[setting]]));
export const savedPreset = (name: string): Any => loaded.openai?.openai_settings?.[loaded.openai?.openai_setting_names?.[name]];
function remember(): void {
  if (!ready()) return;
  const now = live();
  // 自己写的条目文件里都有，只留内置的
  base = { name: String(oai().preset_settings_openai ?? ''), now: structuredClone({ ...now, extensions: null, prompts: prompts().filter((p) => p.system_prompt || p.marker) }) };
}

const NONE: Changes = { ids: new Set(), groups: new Set(), n: 0 };
export const unsaved = (): boolean => changes().n > 0;
/** 还没保存到预设文件的改动 */
export function changes(): Changes {
  const o = loaded.openai, s = oai();
  const name = String(s?.preset_settings_openai ?? '');
  const saved = savedPreset(name);
  if (!saved || !o?.settingsToUpdate) return NONE;
  const now = live();
  const skip = new Set<string>();
  for (const [key, [sel, , , connection]] of Object.entries<Any>(o.settingsToUpdate)) {
    if (connection) skip.add(key);
    // 超过现在的模型的上限时（上下文、温度等），酒馆会自动调小，不是玩家改的
    else if (typeof saved[key] === 'number' && saved[key] > Number(now[key]) && /^#[\w-]+$/.test(sel)) {
      const max = (document.querySelector(sel) as HTMLInputElement | null)?.max;
      if (max && Number(max) === Number(now[key])) skip.add(key);
    }
  }
  return presetChanges(now, saved, skip, pm()?.activeCharacter?.id ?? 100001, rawGroups, base?.name === name ? base.now : null);
}

const click = (sel: string) => document.querySelector<HTMLElement>(sel)?.click();
/**
 * 新建一个预设，内容和正在用的一样。自己问名字、自己存，不点酒馆的「另存为」：
 * 名字和已有的预设一样时，它不问就把那个预设盖掉。
 */
async function saveAsNew(): Promise<void> {
  const o = loaded.openai;
  const manager = ctx().getPresetManager?.('openai');
  if (!o?.getChatCompletionPreset || !manager?.savePreset || !manager.getAllPresets) { click('#new_oai_preset'); return; }
  const name = await askText(t('新预设的名字'), '', t('新建'));
  if (!name) return;
  // 不分大小写：Windows 上两个只差大小写的名字是同一个文件
  const taken = (manager.getAllPresets() as string[]).find((n) => n.toLowerCase() === name.toLowerCase());
  if (taken) { toast('error', t('已经有预设叫「{name}」。换个名字再建。', { name: taken }), t('预设')); return; }
  const body = structuredClone(o.getChatCompletionPreset());
  // 没存上时酒馆会弹通知；存上了它会把新预设加进列表并选中
  try { await manager.savePreset(name, body); } catch (e) { console.error('[RedBird] could not save the new preset', e); return; }
  const c = ctx();
  const ev = (c.eventTypes ?? c.event_types)?.OAI_PRESET_SAVED;
  if (ev) await c.eventSource?.emit?.(ev, { data: body, presetName: name });
  bump();
}

export const presetActs = {
  saveAs: () => { void saveAsNew(); },
  import: () => click('#import_oai_preset'),
  export: () => click('#export_oai_preset'),
  rename: () => click('#openai_api-presets [data-preset-manager-rename="openai"]'),
  importPrompts: () => pm()?.handleImport?.(),
  exportPrompts: () => pm()?.handleFullExport?.(),
  resetOrder: () => pm()?.handleCharacterReset?.(),
};

const texts = (o: Any): Record<string, string> => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k, JSON.stringify(v)]));
/**
 * 写进预设文件。点的那一刻的内容写进那一刻的预设：酒馆自己的「更新预设」存完会把选中的预设改回去，
 * 等的时候换了预设，两个预设的内容就串了，所以不点它的按钮。
 */
let saving = false;
export async function save(): Promise<void> {
  if (saving) return; // 上一次还没存完：新的改动还算「未保存」，存完再点
  saving = true;
  try { await saveNow(); } finally { saving = false; }
}

async function saveNow(): Promise<void> {
  const o = loaded.openai;
  const name = currentPresetName();
  const manager = ctx().getPresetManager?.('openai');
  if (!o?.getChatCompletionPreset || !manager?.savePreset || !savedPreset(name)) { click('#update_oai_preset'); return; }
  const body = structuredClone(o.getChatCompletionPreset());
  // 和改专用模型、预设正则、预设脚本排一条队：它们也是存整份预设，同时存会互相盖掉。
  // 排队时它们写进文件的那几项（这里点保存的时候还没有），以文件里的为准
  // extensions 里一项一项比：正则、提示词分组都在里面，整个换掉会丢了没保存的分组改动
  const parts = (o: Any): Any[] => { const { extensions, ...rest } = o ?? {}; return [rest, extensions ?? {}]; };
  const was = parts(savedPreset(name)).map(texts);
  const done = await regexJob(async () => {
    const file = savedPreset(name);
    parts(file).forEach((from, i) => {
      const now = texts(from), old = was[i];
      const changed = [...new Set([...Object.keys(old), ...Object.keys(now)])].filter((key) => old[key] !== now[key]);
      const to = i && changed.length ? (body.extensions ??= {}) : body;
      for (const key of changed) { if (key in now) to[key] = structuredClone(from[key]); else delete to[key]; }
    });
    // 没存上时酒馆会弹通知
    try { await manager.savePreset(name, body, { skipUpdate: true }); } catch (e) { console.error('[RedBird] could not save the preset', e); return false; }
    const saved = savedPreset(name);
    if (saved) Object.assign(saved, body);
    return true;
  });
  if (!done) return;
  const c = ctx();
  const ev = (c.eventTypes ?? c.event_types)?.OAI_PRESET_SAVED;
  if (ev) await c.eventSource?.emit?.(ev, { data: body, presetName: name });
  toast('success', t('已保存「{name}」。', { name }), t('预设'));
  bump();
}

/** 回到预设文件里存的样子；API 和模型不动 */
export async function revert(): Promise<void> {
  const o = loaded.openai;
  const name = currentPresetName();
  const saved = savedPreset(name);
  // 文件里没写的项，酒馆换预设时不动它：自己放回去
  if (saved && base?.name === name) for (const [key, [sel, setting, , connection]] of Object.entries<Any>(o?.settingsToUpdate ?? {})) {
    const was = base.now[key];
    if (connection || saved[key] !== undefined || was === undefined || was === null || typeof was === 'object' || String(was) === String(oai()[setting]) || !/^#[\w-]+$/.test(sel)) continue;
    setField(sel.slice(1), was as string | number | boolean);
    // 续写后缀的输入框，酒馆没有监听
    oai()[setting] = was;
  }
  if (saved && !saved.prompt_order && base?.name === name && base.now.prompt_order) oai().prompt_order = structuredClone(base.now.prompt_order);
  await withoutPresetBinding(async () => { window.jQuery?.('#settings_preset_openai').trigger('change'); await o?.getPresetApplicationPromise?.(); });
}

// —— 参数：酒馆面板里的输入框 ——

export type StField = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
export const field = (id: string): StField | null => document.getElementById(id) as StField | null;

/** 现在的 API 有没有这一项：酒馆把不适用的整块（data-source）藏起来 */
export function applies(id: string): boolean {
  const el = field(id);
  if (!el) return false;
  for (let p: HTMLElement | null = el; p && p.id !== 'left-nav-panel'; p = p.parentElement) if (p.hasAttribute('data-source') && p.style.display === 'none') return false;
  return true;
}

/** 写进酒馆的输入框并发事件：酒馆有的听 input，有的听 change，两个都发 */
export function setField(id: string, v: string | number | boolean): void {
  const el = field(id);
  if (!el) return;
  if (typeof v === 'boolean') (el as HTMLInputElement).checked = v; else el.value = String(v);
  const $ = window.jQuery;
  if ($) $(el).trigger('input').trigger('change');
  else { el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }
  bump();
}

let installed = false;
export function installPresetBridge(): void {
  if (installed) return;
  installed = true;
  const c = ctx();
  const e = c.eventTypes ?? c.event_types ?? {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  // 一次换预设会连着来好几个事件，合成一次；等酒馆把 Token 数、顺序都写好再读
  const later = () => { clearTimeout(timer); timer = setTimeout(() => { gate(); if (base?.name !== String(oai()?.preset_settings_openai ?? '')) remember(); bump(); }, 120); };
  // 酒馆刚换好预设：马上记，玩家还来不及改
  if (e.OAI_PRESET_CHANGED_AFTER) c.eventSource?.on?.(e.OAI_PRESET_CHANGED_AFTER, remember);
  for (const ev of [e.OAI_PRESET_CHANGED_AFTER, e.PRESET_CHANGED, e.OAI_PRESET_SAVED, e.PRESET_RENAMED, e.PRESET_DELETED, e.SETTINGS_UPDATED, e.CHATCOMPLETION_SOURCE_CHANGED, e.CHATCOMPLETION_MODEL_CHANGED, e.MAIN_API_CHANGED, e.CHAT_CHANGED, e.GENERATE_AFTER_DATA]) if (ev) c.eventSource?.on?.(ev, later);
  later();
}
