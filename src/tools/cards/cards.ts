/**
 * 角色档案：everything that belongs to one card — what the card itself carries (lorebook, scoped
 * regex, Tavern Helper scripts, author fields) plus what the user fills in by hand (source links,
 * author notes, required extensions, recommended preset).
 *
 * Hand-filled data lives in extension_settings.redbird_tools (cards / regexOwners); the recommended
 * preset is the `preset` of the 换卡体检 profile, so switching cards can restore it.
 */
import { t } from '../../i18n/i18n';
import { saveFiles } from '../../st/saveFile';
import { signal } from '@preact/signals';
import { track } from '../../st/busy';
import {
  autoSourceUrl,
  backupFileName,
  cardBookEntries,
  detectContacts,
  diffBooks,
  emptyRecord,
  findOrphans,
  isRecordEmpty,
  mergeRecords,
  parseArchive,
  ARCHIVE_FORMAT,
  worldBookEntries,
  type ArchiveFile,
  type BookDiff,
  type CardRecord,
  type Contact,
  type ModelChoice,
  type OrphanRecord,
  type RegexOwner,
  type RequiredExt,
} from '../../core/cards';
import { APP_NAME, charaFileName, ctx, currentCharacter, loaded, reloadChatSafe, runSlash, saveSettings, settings, slashQuote, thCharacterScriptsEnabled, toast, type Any, type CardFacts, type EnvProfile, confirmText } from '../../st/st';
import { refreshEnv, thScripts } from '../env/env';
import { profileEmpty } from '../env/setup';
import { markDeleted, syncStore } from '../../st/store';
import { putBack } from '../../core/regexList';
import { allowPlace, isPlaceAllowed, moveScripts, newRegexId, presetHome, regexJob, updateGlobalRegex, type Moved, type RegexPlace } from '../../st/regexStore';

/** Avatar of the card shown in 档案; null = follow the current card. */
export const archiveTarget = signal<string | null>(null);
/** Bumped after every change so views re-read settings. */
export const archiveVersion = signal(0);
const bump = () => { archiveVersion.value++; };

// ---------------------------------------------------------- characters ---

export function allCharacters(): Any[] {
  return ((ctx().characters ?? []) as Any[]).filter((c) => c?.avatar);
}

export function findChar(avatar: string): { char: Any; chid: number } | null {
  const list: Any[] = ctx().characters ?? [];
  const chid = list.findIndex((c) => c?.avatar === avatar);
  return chid >= 0 ? { char: list[chid], chid } : null;
}

export async function ensureFullCharacter(avatar: string): Promise<void> {
  const f = findChar(avatar);
  if (f?.char?.shallow && typeof ctx().unshallowCharacter === 'function') {
    await ctx().unshallowCharacter(f.chid);
    // 没读成功时酒馆不报错，卡还是不完整的：这时不刷新，不然档案页会一直重读
    if (!findChar(avatar)?.char?.shallow) bump();
  }
}

export function thumbnailUrl(avatar: string): string {
  return `/thumbnail?type=avatar&file=${encodeURIComponent(avatar)}`;
}

// ---------------------------------------------------------- extensions ---

export interface ExtInfo { id: string; name: string; enabled: boolean }

// 角色列表里每张卡都要问一遍「装了哪些插件」，结果只在启用 / 停用插件后才变，记下来复用
let extCache: { key: string; list: ExtInfo[] } | null = null;

export function installedExtensions(): ExtInfo[] {
  const names: string[] = loaded.extensions?.extensionNames ?? [];
  const disabled: string[] = ctx().extensionSettings?.disabledExtensions ?? [];
  const key = `${names.length}|${disabled.join(',')}`;
  if (extCache?.key === key) return extCache.list;
  const list = names.filter((n) => n.startsWith('third-party/')).map((n) => {
    const id = n.replace('third-party/', '');
    let name = id;
    try { name = loaded.extensions?.getExtensionManifest?.(n)?.display_name || id; } catch { /* ignore */ }
    return { id, name, enabled: !disabled.includes(n) };
  });
  extCache = { key, list };
  return list;
}

export const loose = (s: string) => s.toLowerCase().replace(/[^a-z0-9一-鿿]+/g, '');

/**
 * ST loads one copy per folder name (the per-user copy wins over a global one with the same name),
 * so matching by folder name is enough to know whether the extension that actually runs is on.
 */
export function matchExtension(req: RequiredExt, installed: ExtInfo[]): ExtInfo | undefined {
  const k = loose(req.name);
  if (!k) return undefined;
  return installed.find((e) => loose(e.id) === k || loose(e.name) === k)
    ?? installed.find((e) => loose(e.id).includes(k) || loose(e.name).includes(k) || (loose(e.id).length >= 4 && k.includes(loose(e.id))));
}

export type ExtStatus = 'enabled' | 'disabled' | 'missing';
export function extStatus(req: RequiredExt, installed = installedExtensions()): { status: ExtStatus; match?: ExtInfo } {
  const match = matchExtension(req, installed);
  return { status: !match ? 'missing' : match.enabled ? 'enabled' : 'disabled', match };
}

const TAVERN_HELPER: RequiredExt = { name: 'JS-Slash-Runner', url: 'https://github.com/N0VI028/JS-Slash-Runner' };

// ---------------------------------------------------------- card info ---

export type WorldState = 'ok' | 'missing' | 'unbound' | 'none';

export interface CardInfo {
  avatar: string;
  name: string;
  isCurrent: boolean;
  shallow: boolean;
  creator: string;
  version: string;
  creatorNotes: string;
  tags: string[];
  contacts: Contact[];
  autoSource: string;
  world: { name: string; state: WorldState; embedded: number | null; extra: string[]; importName: string };
  regex: { total: number; enabled: number; allowed: boolean };
  scripts: { total: number; enabled: boolean; names: string[] };
  /** Requirements derived from the card itself (e.g. Tavern Helper scripts → 酒馆助手). */
  autoExts: { req: RequiredExt; reason: string }[];
  record?: CardRecord;
  preset?: { api: string; name: string };
}

export function worldNames(): string[] {
  return loaded.worldInfo?.world_names ?? [];
}

/**
 * 卡里的正则、脚本、世界书各有多少。完整的卡现读，顺便记下；只有名字等几项的卡（懒加载）用记下的，
 * 没记过或卡换过了 = null（这张卡就不显示这几样的提醒，而不是显示成「没有」）。
 */
export function cardFacts(char: Any): CardFacts | null {
  const all = (settings().cardFacts ??= {});
  const d = char.data ?? {};
  const key = `${char.data_size ?? ''}|${d.character_version ?? ''}`;
  if (char.shallow) {
    const f = all[char.avatar];
    return f && f.key === key ? f : null;
  }
  const ext = d.extensions ?? {};
  const rx: Any[] = ext.regex_scripts ?? [];
  const book = d.character_book;
  const f: CardFacts = {
    key,
    regex: rx.length,
    regexOn: rx.filter((r) => !r.disabled).length,
    scripts: thScripts(ext.tavern_helper ?? ext.TavernHelper_scripts).length,
    book: book?.entries ? book.entries.length : null,
    bookName: book?.name ?? '',
  };
  if (JSON.stringify(all[char.avatar]) !== JSON.stringify(f)) { all[char.avatar] = f; saveSettings(); }
  return f;
}

export function cardInfo(char: Any): CardInfo {
  const d = char.data ?? {};
  const ext = d.extensions ?? {};
  const es = ctx().extensionSettings ?? {};
  const names = worldNames();
  const bound: string = ext.world ?? '';
  const facts = cardFacts(char);
  const state: WorldState = bound ? (names.includes(bound) ? 'ok' : 'missing') : facts?.book ? 'unbound' : 'none';
  const extra: string[] = loaded.worldInfo?.world_info?.charLore?.find((e: Any) => e.name === charaFileName(char.avatar))?.extraBooks ?? [];
  const th = char.shallow ? [] : thScripts(ext.tavern_helper ?? ext.TavernHelper_scripts);
  const scriptCount = facts?.scripts ?? 0;
  const autoExts: CardInfo['autoExts'] = [];
  if (scriptCount) autoExts.push({ req: TAVERN_HELPER, reason: t('卡里有 {n} 个酒馆助手脚本', { n: scriptCount }) });
  const cur = currentCharacter();
  return {
    avatar: char.avatar,
    name: char.name ?? d.name ?? '',
    isCurrent: !!cur && cur.avatar === char.avatar,
    shallow: !!char.shallow,
    creator: d.creator ?? char.creator ?? '',
    version: d.character_version ?? '',
    creatorNotes: d.creator_notes ?? char.creatorcomment ?? '',
    tags: d.tags ?? char.tags ?? [],
    contacts: detectContacts(`${d.creator ?? ''}\n${d.creator_notes ?? ''}`),
    autoSource: autoSourceUrl(ext),
    world: {
      name: bound,
      state,
      embedded: facts?.book ?? null,
      extra,
      importName: bound || facts?.bookName || `${char.name}'s Lorebook`,
    },
    regex: {
      total: facts?.regex ?? 0,
      enabled: facts?.regexOn ?? 0,
      allowed: (es.character_allowed_regex ?? []).includes(char.avatar),
    },
    scripts: {
      total: scriptCount,
      enabled: thCharacterScriptsEnabled(es, char),
      names: th.map((s) => s.name),
    },
    autoExts,
    record: settings().cards[char.avatar],
    preset: settings().profiles[char.avatar]?.preset,
  };
}

/** Everything this card needs, hand-filled first, then derived ones not already listed. */
export function requiredExtensions(info: CardInfo): { req: RequiredExt; reason?: string; auto: boolean }[] {
  const manual = (info.record?.extensions ?? []).map((req) => ({ req, auto: false }));
  const installed = installedExtensions();
  const manualIds = new Set(manual.map((m) => matchExtension(m.req, installed)?.id ?? loose(m.req.name)));
  const auto = info.autoExts
    .filter((a) => !manualIds.has(matchExtension(a.req, installed)?.id ?? loose(a.req.name)))
    .map((a) => ({ ...a, auto: true }));
  return [...manual, ...auto];
}

// ------------------------------------------------------------ records ---

export function updateRecord(avatar: string, cardName: string, patch: Partial<CardRecord>): void {
  const s = settings();
  const next: CardRecord = { ...(s.cards[avatar] ?? emptyRecord(cardName)), ...patch, cardName, updatedAt: new Date().toISOString() };
  if (isRecordEmpty(next)) { delete s.cards[avatar]; markDeleted('cards', avatar); }
  else s.cards[avatar] = next;
  saveSettings();
  bump();
}

// --------------------------------------------------- recommended preset ---

/** 预设属于哪种 API，给人看的名字。 */
export function apiLabel(api: string): string {
  return ({ openai: t('对话补全'), textgenerationwebui: t('文本补全'), kobold: 'KoboldAI', novel: 'NovelAI' } as Record<string, string>)[api] ?? api;
}

export function presetApi(): string {
  try {
    return loaded.regexEngine?.getCurrentPresetAPI?.() ?? ctx().mainApi ?? '';
  } catch {
    return ctx().mainApi ?? '';
  }
}

export function currentPresetName(): string {
  try {
    return ctx().getPresetManager()?.getSelectedPresetName?.() ?? '';
  } catch {
    return '';
  }
}

export function presetNames(): string[] {
  try {
    return ctx().getPresetManager()?.getAllPresets?.() ?? [];
  } catch {
    return [];
  }
}

export function presetRegexCount(name: string): number {
  try {
    const p = ctx().getPresetManager()?.getCompletionPresetByName?.(name);
    return (p?.extensions?.regex_scripts ?? []).length;
  } catch {
    return 0;
  }
}

/** 卡的美化：和这张卡聊天时整个界面换成这套美化。null = 不指定。 */
export function setCardTheme(avatar: string, cardName: string, name: string | null): void {
  const s = settings();
  const p: EnvProfile = s.profiles[avatar] ?? { cardName };
  if (name) p.theme = name;
  else delete p.theme;
  p.cardName = cardName;
  p.updatedAt = new Date().toISOString();
  if (profileEmpty(p)) { delete s.profiles[avatar]; markDeleted('profiles', avatar); }
  else s.profiles[avatar] = p;
  saveSettings();
  bump();
}

export function setRecommendedPreset(avatar: string, cardName: string, name: string | null): void {
  const s = settings();
  const p: EnvProfile = s.profiles[avatar] ?? { cardName };
  if (name) p.preset = { api: presetApi(), name };
  else delete p.preset;
  p.cardName = cardName;
  p.updatedAt = new Date().toISOString();
  if (profileEmpty(p)) { delete s.profiles[avatar]; markDeleted('profiles', avatar); }
  else s.profiles[avatar] = p;
  saveSettings();
  refreshEnv();
  bump();
}

/** Switch to a preset by its exact name. /preset falls back to the closest-named preset, so check first. */
export async function switchPreset(name: string): Promise<boolean> {
  if (!presetNames().includes(name)) {
    toast('error', t('没有换预设。找不到「{name}」，可能已经删除或改名了。', { name }), t('预设'));
    return false;
  }
  await track('preset', () => runSlash(`/preset ${slashQuote(name)}`));
  refreshEnv();
  bump();
  return true;
}

// ------------------------------------------------------------ lorebooks ---

export async function checkWorld(info: CardInfo): Promise<BookDiff | null> {
  if (info.world.state !== 'ok' || info.world.embedded === null) return null;
  await ensureFullCharacter(info.avatar);
  const f = findChar(info.avatar);
  const data = await loaded.worldInfo?.loadWorldInfo?.(info.world.name);
  if (!f || f.char.shallow || !data) return null;
  return diffBooks(cardBookEntries(f.char.data?.character_book), worldBookEntries(data));
}

const toBase64 = (text: string): string => bytesToBase64(new TextEncoder().encode(text));

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Save the current world file to data/<user>/user/files before it gets overwritten. */
export async function backupWorld(name: string): Promise<string> {
  const data = await loaded.worldInfo?.loadWorldInfo?.(name);
  if (!data) throw new Error(t('读不到世界书「{name}」', { name }));
  const file = backupFileName(name, new Date());
  const res = await fetch('/api/files/upload', {
    method: 'POST',
    headers: ctx().getRequestHeaders(),
    body: JSON.stringify({ name: file, data: toBase64(JSON.stringify({ ...data, rbtBackupOf: name }, null, 2)) }),
  });
  if (!res.ok) throw new Error(t('备份失败：{status} {text}', { status: res.status, text: await res.text() }));
  settings().worldBackups.push({ file, world: name, at: new Date().toISOString(), n: Object.keys(data.entries ?? {}).length });
  saveSettings();
  return file;
}

/** 条目数：卡里的 entries 是数组，世界书文件里是对象 */
export function entryCount(entries: unknown): number {
  return Array.isArray(entries) ? entries.length : entries && typeof entries === 'object' ? Object.keys(entries).length : 0;
}

/** 把卡里自带的世界书存一个备份文件（全局工具箱 › 备份里能恢复）。world = 列表里写的名字（卡绑的世界书名）。 */
export async function backupCardBook(avatar: string, world: string, book: Any): Promise<void> {
  const file = backupFileName(t('{world}（卡里原来的）', { world }), new Date());
  const res = await fetch('/api/files/upload', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ name: file, data: toBase64(JSON.stringify({ character_book: book, rbtBackupOf: avatar }, null, 2)) }) });
  if (!res.ok) throw new Error(t('备份失败：{status}', { status: res.status }));
  settings().worldBackups.push({ file, world, at: new Date().toISOString(), card: avatar, n: entryCount(book.entries) });
  saveSettings();
}

/** 世界书条目 → 卡里的 character_book 条目（和酒馆保存角色卡时 convertWorldInfoToCharacterBook 写的一样）。 */
function worldToCharacterBook(name: string, entries: Record<string, Any>): Any {
  return {
    name,
    entries: Object.values(entries).map((e: Any) => ({
      id: e.uid, keys: e.key, secondary_keys: e.keysecondary, comment: e.comment, content: e.content, constant: e.constant, selective: e.selective,
      insertion_order: e.order, enabled: !e.disable, position: e.position == 0 ? 'before_char' : 'after_char', use_regex: true,
      extensions: {
        ...e.extensions, position: e.position, exclude_recursion: e.excludeRecursion, display_index: e.displayIndex,
        probability: e.probability ?? null, useProbability: e.useProbability ?? false, depth: e.depth ?? 4, selectiveLogic: e.selectiveLogic ?? 0,
        outlet_name: e.outletName ?? '', group: e.group ?? '', group_override: e.groupOverride ?? false, group_weight: e.groupWeight ?? null,
        prevent_recursion: e.preventRecursion ?? false, delay_until_recursion: e.delayUntilRecursion ?? false, scan_depth: e.scanDepth ?? null,
        match_whole_words: e.matchWholeWords ?? null, use_group_scoring: e.useGroupScoring ?? false, case_sensitive: e.caseSensitive ?? null,
        automation_id: e.automationId ?? '', role: e.role ?? 0, vectorized: e.vectorized ?? false, sticky: e.sticky ?? null, cooldown: e.cooldown ?? null,
        delay: e.delay ?? null, match_persona_description: e.matchPersonaDescription ?? false, match_character_description: e.matchCharacterDescription ?? false,
        match_character_personality: e.matchCharacterPersonality ?? false, match_character_depth_prompt: e.matchCharacterDepthPrompt ?? false,
        match_scenario: e.matchScenario ?? false, match_creator_notes: e.matchCreatorNotes ?? false, triggers: e.triggers ?? [], ignore_budget: e.ignoreBudget ?? false,
      },
    })),
  };
}

/** 卡没读完整就写，会漏掉备份：写之前都先查，没读完整就说这一句 */
export const cardUnread = (name: string): string => t('没能更新「{name}」卡里的世界书，因为读不到这张卡的完整内容。请刷新后再试。', { name });

/** 和酒馆服务器的 deepMerge 一样：对象逐层合并，数组和其他值整个换掉。让内存里的卡和磁盘上的一样。 */
function mergeLikeServer(target: Any, source: Any): Any {
  if (!target || typeof target !== 'object' || Array.isArray(target)) return source;
  const out: Any = { ...target };
  for (const [k, v] of Object.entries(source ?? {})) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k]) ? mergeLikeServer(out[k], v) : v;
  }
  return out;
}

/**
 * 把一本世界书写进卡里，内存里的也改成一样。world：同时把它设成了这张卡的主要世界书。
 * 卡里写着 character_book: null 时，服务器第一次合并只会得到空的 {}，再合并一次才写得进去。
 */
export async function writeCardBook(f: { char: Any; chid: number }, book: Any, world?: string): Promise<void> {
  const avatar: string = f.char.avatar;
  for (let left = f.char.data?.character_book === null ? 2 : 1; left > 0; left--) {
    const res = await fetch('/api/characters/merge-attributes', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ avatar, data: { character_book: book } }) });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  }
  keepCardBook(f, book, world);
}

/** 酒馆的角色编辑页正开着这张卡（新建角色时也用这一页，那时不算） */
function editingCard(avatar: string): boolean {
  return document.getElementById('form_create')?.getAttribute('actiontype') === 'editcharacter'
    && (document.getElementById('avatar_url_pole') as HTMLInputElement | null)?.value === avatar;
}

/** 编辑页里另外存着主要世界书的名字，保存角色时按它写：绑定后不改它，下次保存就把绑定清掉了 */
function keepBinding(avatar: string, world: string): void {
  const el = editingCard(avatar) ? document.getElementById('character_world') as HTMLInputElement | null : null;
  if (el) el.value = world;
}

function keepCardBook(f: { char: Any; chid: number }, book: Any, world?: string): void {
  if (world !== undefined) keepBinding(f.char.avatar, world);
  const merged = mergeLikeServer(f.char.data?.character_book, book);
  if (f.char.data) f.char.data.character_book = merged;
  // 酒馆下次保存这张卡时用 json_data 打底（和它自己的 writeExtensionField 一样），不改的话会把旧的写回去
  if (!f.char.json_data) return;
  try {
    const j = JSON.parse(f.char.json_data);
    j.data = { ...(j.data ?? {}), character_book: merged };
    f.char.json_data = JSON.stringify(j);
    if (editingCard(f.char.avatar)) {
      const el = document.getElementById('character_json_data') as HTMLTextAreaElement | null;
      if (el) el.value = f.char.json_data;
    }
  } catch { /* json_data 坏了就不动它 */ }
}

/**
 * 「用现在的更新卡里的」：把绑定的世界书写回卡里自带的那份（之后导出、分享这张卡带的就是它）。
 * 写之前把卡里原来那份存一个备份文件。
 */
export async function updateCardBook(avatar: string): Promise<boolean> {
  // 酒馆开了「延迟加载角色」时，没打开过的卡读不到里面的世界书：先读完整，不然会漏掉备份
  try { await ensureFullCharacter(avatar); } catch { /* 下面按没读完整处理 */ }
  const f = findChar(avatar);
  if (f?.char?.shallow) { toast('error', cardUnread(f.char.name)); return false; }
  const name: string = f?.char?.data?.extensions?.world ?? '';
  const data = name ? await loaded.worldInfo?.loadWorldInfo?.(name) : null;
  if (!f || !data?.entries) { toast('error', name ? t('卡里的世界书没有更新，因为读不到世界书「{name}」。', { name }) : t('卡里的世界书没有更新，因为这张卡没有绑世界书。')); return false; }
  try {
    const old = f.char.data?.character_book;
    if (old) await backupCardBook(avatar, name, old);
    const book = worldToCharacterBook(name, data.entries);
    await writeCardBook(f, book);
    toast('success', t('已更新卡里的世界书。原来的版本已备份。'));
    bump();
    return true;
  } catch (e) {
    toast('error', t('没能更新「{name}」卡里的世界书。请再试一次。（{msg}）', { name: f.char.name, msg: String((e as Error)?.message ?? e) }));
    return false;
  }
}

/**
 * 把一本世界书设成这张卡自己的（酒馆的「主要世界书」），并写进卡里，之后导出、分享这张卡会带上它。
 * 和在酒馆角色编辑里「链接到世界书」选「主要世界书」一样。只在这张卡还没有自己的世界书时用。
 */
export async function bindCardWorld(avatar: string, name: string): Promise<boolean> {
  try { await ensureFullCharacter(avatar); } catch { /* 下面按没读完整处理 */ }
  const f = findChar(avatar);
  if (f?.char?.shallow) { toast('error', cardUnread(f.char.name), t('角色档案')); return false; }
  const data = await loaded.worldInfo?.loadWorldInfo?.(name);
  if (!f || !data?.entries) { toast('error', t('没能绑定世界书「{name}」，因为读不到它。请刷新后再试。', { name }), t('角色档案')); return false; }
  try {
    await ctx().writeExtensionField(f.chid, 'world', name);
    const book = worldToCharacterBook(name, data.entries);
    await writeCardBook(f, book, name);
    skipWorldPrompt(avatar);
    toast('success', t('已把世界书「{name}」绑定给「{char}」。', { name, char: f.char.name }), t('角色档案'));
    refreshEnv();
    bump();
    return true;
  } catch (e) {
    toast('error', t('没能把世界书「{name}」绑定给「{char}」。请再试一次。（{msg}）', { name, char: f.char.name, msg: String((e as Error)?.message ?? e) }), t('角色档案'));
    return false;
  }
}

/** 酒馆打开带世界书的卡时，每张卡会弹一次英文的「要不要导入」。工具箱自己导入时，让它别再问。 */
export function skipWorldPrompt(avatar: string): void {
  try { ctx().accountStorage?.setItem(`AlertWI_${avatar}`, 'true'); } catch { /* ignore */ }
}

export type ImportResult = 'imported' | 'overwritten' | 'exists' | 'nobook' | 'failed';

/**
 * Import the card's embedded lorebook (same as ST's "导入卡内世界书"), binding it to the card if needed.
 * Never overwrites an existing world file unless `overwrite` is set, and then backs it up first.
 */
export async function importCardWorld(avatar: string, { overwrite = false, quiet = false } = {}): Promise<ImportResult> {
  // 懒加载时没打开过的卡读不到世界书，先把整张卡读回来
  await ensureFullCharacter(avatar);
  const f = findChar(avatar);
  const wi = loaded.worldInfo;
  const book = f?.char?.data?.character_book;
  if (!f || !wi || !book?.entries?.length) return 'nobook';
  const info = cardInfo(f.char);
  const name = info.world.importName;
  const exists = worldNames().includes(name);
  // 酒馆存文件时会去掉特殊符号，有的系统不分大小写：「A:B」会盖掉另一本「AB」
  // eslint-disable-next-line no-control-regex
  const plain = (n: string) => n.replace(/[/?<>\\:*|"\u0000-\u001f\u0080-\u009f]/g, '').normalize('NFC').toLowerCase();
  const clash = !exists && worldNames().some((n) => plain(n) === plain(name));
  if ((exists && !overwrite) || clash) return 'exists';
  try {
    let backup = '';
    if (exists) backup = await backupWorld(name);
    await wi.saveWorldInfo(name, wi.convertCharacterBook(structuredClone(book)), true);
    await wi.updateWorldInfoList();
    if (f.char.data?.extensions?.world !== name) await ctx().writeExtensionField(f.chid, 'world', name);
    keepBinding(avatar, name);
    skipWorldPrompt(avatar);
    if (!quiet) {
      toast('success', exists
        ? t('已用卡里的世界书替换「{name}」。原来的版本已备份。', { name })
        : t('已从卡里导入世界书「{name}」，并绑定到「{char}」。', { name, char: f.char.name }), t('角色档案'));
    }
    refreshEnv();
    bump();
    return exists ? 'overwritten' : 'imported';
  } catch (e) {
    console.error('[RedBird] world import failed', e);
    toast('error', t('没能导入世界书「{name}」。请再试一次。（{msg}）', { name, msg: (e as Error).message }), t('角色档案'));
    return 'failed';
  }
}

/** Cards whose embedded lorebook could be imported without overwriting anything. */
export function cardsMissingWorld(): CardInfo[] {
  const names = worldNames();
  return allCharacters().map(cardInfo).filter((i) => i.world.embedded && (i.world.state === 'missing' || (i.world.state === 'unbound' && !names.includes(i.world.importName))));
}

export async function importAllMissingWorlds(): Promise<number> {
  let n = 0;
  for (const i of cardsMissingWorld()) if ((await importCardWorld(i.avatar, { quiet: true })) === 'imported') n++;
  toast('success', t('已从卡里导入 {n} 本世界书。', { n }), t('角色档案'));
  return n;
}

// ----------------------------------------------------------- regex owners ---

export function globalRegexScripts(): Any[] {
  return ctx().extensionSettings?.regex ?? [];
}

/**
 * 把全局正则移进一张卡或一个预设（酒馆自己的「卡里的正则」「预设里的正则」，只在那张卡 / 那个预设里运行）。
 * 酒馆自带的「移动」只能移到正在聊的卡和正在用的预设，这里哪个都行。移过去的正则打开，
 * 顺手允许那张卡 / 那个预设的正则运行，再从全局删掉。弹一条通知，点一下全部移回全局。
 */
export const leftText = (n: number, e: Error): string => t('已把 {n} 条正则移到全局，但没能确认原处的已删掉。如果两边都有，请删掉一份。（{error}）', { n, error: e.message });
type MoveTo = RegexOwner & { kind: 'card' | 'preset' };
const placeFor = (to: MoveTo): RegexPlace => (to.kind === 'card' ? { kind: 'card', key: to.key } : { kind: 'preset', key: to.key, api: presetHome(to.key) });

/**
 * 以前的版本可以给全局正则选「属于」哪张卡 / 哪个预设，换卡时自动开关。现在去掉了：
 * 刷新页面后把它们移进选好的卡 / 预设（卡、预设或正则不在了的只删记录），记录都删掉。
 * 要在角色列表载入后调用（不然卡都找不到，记录会被当成没用的删掉）。
 */
export async function migrateRegexOwners(): Promise<void> {
  const s = settings();
  const ids = Object.keys(s.regexOwners);
  if (!ids.length) return;
  const global = new Set(globalRegexScripts().map((r) => String(r.id)));
  const moves: { id: string; to: MoveTo }[] = [];
  for (const id of ids) {
    const o = s.regexOwners[id];
    if (global.has(id) && ((o.kind === 'card' && findChar(o.key)) || (o.kind === 'preset' && presetHome(o.key)))) moves.push({ id, to: o as MoveTo });
    else { delete s.regexOwners[id]; markDeleted('regexOwners', id); }
  }
  saveSettings();
  if (moves.length) await moveRegex(moves, (n) => t('以前选了「属于」的 {n} 条正则，已移进选好的卡和预设里。', { n }));
}

export async function moveRegex(moves: { id: string; to: MoveTo }[], message?: (n: number) => string): Promise<void> {
  const global: RegexPlace = { kind: 'global' };
  const groups = new Map<string, { to: MoveTo; at: RegexPlace; ids: string[] }>();
  for (const m of moves) {
    const k = `${m.to.kind}:${m.to.key}`;
    if (!groups.has(k)) groups.set(k, { to: m.to, at: placeFor(m.to), ids: [] });
    groups.get(k)!.ids.push(m.id);
  }
  const done: (Moved & { to: MoveTo; at: RegexPlace; wasAllowed: boolean })[] = [];
  await regexJob(async (io) => {
    for (const g of groups.values()) {
      try {
        const r = await moveScripts(io, global, g.at, g.ids, (s) => ({ ...s, disabled: false }));
        if (!r) continue;
        const wasAllowed = isPlaceAllowed(g.at);
        if (!wasAllowed) allowPlace(g.at, true);
        done.push({ ...r, to: g.to, at: g.at, wasAllowed });
      } catch (e) {
        console.error('[RedBird] regex move failed', g.to, e);
      }
    }
  });
  const removed = done.flatMap((d) => d.gone);
  const moved = new Set(done.flatMap((d) => [...d.ids.keys()]));
  if (!moved.size) { toast('error', t('没能移过去。请刷新页面再试一次。')); return; }
  const s = settings();
  for (const id of moved) if (s.regexOwners[id]) { delete s.regexOwners[id]; markDeleted('regexOwners', id); }
  const after = () => { saveSettings(); refreshEnv(); bump(); void reloadChatSafe(); };
  after();

  const undo = async () => {
    let left: Error | undefined;
    try {
      await regexJob(async ({ read, write }) => {
        for (const d of done) {
          const cur = await read(d.at);
          if (!cur) continue;
          const now = new Set(d.ids.values());
          // 移过去以后又改过的，带着改动回来
          const back = d.gone.flatMap((r) => {
            const live = cur.find((x) => String(x.id) === d.ids.get(String(r.s.id)));
            return live ? [{ s: { ...live, id: r.s.id, disabled: r.s.disabled }, index: r.index }] : [];
          });
          const before = new Set((await read(global))!.map((x) => String(x.id)));
          const list = putBack((await read(global))!, back, newRegexId);
          const added = list.filter((x) => !before.has(String(x.id)));
          try { await write(global, list, added); } catch (e) { updateGlobalRegex((l) => l.filter((x) => before.has(String(x.id)) || !added.some((a) => a.id === x.id))); throw e; }
          try { await write(d.at, cur.filter((x) => !now.has(String(x.id)))); } catch (e) { left = e as Error; continue; }
          if (!d.wasAllowed) allowPlace(d.at, false);
        }
      });
      if (left) toast('warning', leftText(removed.length, left)); else toast('success', t('已移回全局。'));
    } catch (e) {
      toast('error', t('没能保存正则。请再试一次。（{error}）', { error: (e as Error).message }));
    } finally { after(); }
  };
  const failed = moves.length - moved.size;
  const what = message ? message(removed.length) : removed.length === 1 ? t('已把「{name}」移到「{to}」里。', { name: removed[0].s.scriptName || t('(未命名正则)'), to: done[0].to.label }) : t('已把 {n} 条正则移到各自的卡和预设里。', { n: removed.length });
  let undone = false;
  toast(failed ? 'warning' : 'success', failed ? t('{what}另有 {n} 条没移成，请再试一次。点这里撤销。', { what, n: failed }) : t('{what}点这里撤销。', { what }), APP_NAME, {
    timeOut: 15000,
    extendedTimeOut: 8000,
    onclick: () => { if (!undone) { undone = true; void undo(); } },
  });
}

// --------------------------------------------------------------- overview ---

export interface Overview {
  cards: CardInfo[];
  byPreset: Map<string, CardInfo[]>;
  byWorld: Map<string, CardInfo[]>;
  /** 卡的美化：美化名 → 用它的卡 */
  byTheme: Map<string, CardInfo[]>;
  unusedWorlds: { name: string; global: boolean }[];
  orphans: OrphanRecord[];
}

export function buildOverview(): Overview {
  const chars = allCharacters();
  const cards = chars.map(cardInfo).sort((a, b) => a.name.localeCompare(b.name, 'zh'));
  const byPreset = new Map<string, CardInfo[]>();
  const byWorld = new Map<string, CardInfo[]>();
  const byTheme = new Map<string, CardInfo[]>();
  const profiles = settings().profiles;
  for (const c of cards) {
    const t = profiles[c.avatar]?.theme;
    if (t) byTheme.set(t, [...(byTheme.get(t) ?? []), c]);
    if (c.preset) byPreset.set(c.preset.name, [...(byPreset.get(c.preset.name) ?? []), c]);
    for (const w of [c.world.name, ...c.world.extra].filter(Boolean)) byWorld.set(w, [...(byWorld.get(w) ?? []), c]);
  }
  const selected: string[] = loaded.worldInfo?.selected_world_info ?? [];
  const unusedWorlds = worldNames().filter((w) => !byWorld.has(w)).map((name) => ({ name, global: selected.includes(name) }));
  const s = settings();
  const recordKeys: Record<string, { cardName: string }> = {};
  for (const [k, v] of Object.entries(s.cards)) recordKeys[k] = v;
  for (const [k, v] of Object.entries(s.profiles)) recordKeys[k] ??= v;
  const orphans = findOrphans(recordKeys, chars.map((c) => ({ avatar: c.avatar, name: c.name })));
  return { cards, byPreset, byWorld, byTheme, unusedWorlds, orphans };
}

/** Move a record (and profile) from an old avatar to a new one. */
export function relink(oldAvatar: string, newAvatar: string): void {
  const s = settings();
  const f = findChar(newAvatar);
  if (s.cards[oldAvatar]) { s.cards[newAvatar] = { ...s.cards[oldAvatar], cardName: f?.char?.name ?? s.cards[oldAvatar].cardName }; delete s.cards[oldAvatar]; markDeleted('cards', oldAvatar); s.cards[newAvatar].updatedAt = new Date().toISOString(); }
  for (const b of s.cardBackups) if (b.avatar === oldAvatar) b.avatar = newAvatar;
  if (s.profiles[oldAvatar]) { s.profiles[newAvatar] = { ...s.profiles[oldAvatar], updatedAt: new Date().toISOString() }; delete s.profiles[oldAvatar]; markDeleted('profiles', oldAvatar); }
  saveSettings();
  refreshEnv();
  bump();
}

export function dropRecord(avatar: string): void {
  const s = settings();
  delete s.cards[avatar];
  delete s.profiles[avatar];
  markDeleted('cards', avatar);
  markDeleted('profiles', avatar);
  saveSettings();
  refreshEnv();
  bump();
}

// ---------------------------------------------------------- export/import ---

export function exportArchive(): void {
  const s = settings();
  const file: ArchiveFile = {
    format: ARCHIVE_FORMAT, version: 1, exportedAt: new Date().toISOString(),
    cards: s.cards, profiles: s.profiles, regexOwners: s.regexOwners,
    presetInfo: s.presetInfo, pluginInfo: s.pluginInfo, worldSources: s.worldSources, themeInfo: s.themeInfo, personaInfo: s.personaInfo,
  };
  void saveFiles([new File([JSON.stringify(file, null, 2)], `RedBird-${t('角色档案@@文件名')}-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' })]);
}

export async function importArchive(text: string, mode: 'merge' | 'overwrite'): Promise<void> {
  const inc = parseArchive(text);
  const s = settings();
  if (mode === 'overwrite') {
    const ok = await confirmText(t('用文件里的档案替换现在的？'), t('现在所有的角色档案、记住的配套、正则归属，以及预设、世界书、插件和美化的来源，都会换成文件里的。现在的会被替换，不能撤销。想留一份的话，先点「导出」。'), t('覆盖'));
    if (!ok) return;
    // 旧版文件里没有人设文件夹，要留着现在的：先取回别的设备刚改的，下面整个替换时才不会丢
    if (!inc.personaInfo) await syncStore();
  }
  s.cards = mergeRecords(s.cards, inc.cards, mode, (v) => v.updatedAt ?? '');
  s.profiles = mergeRecords(s.profiles, inc.profiles as Record<string, EnvProfile>, mode, (v) => v.updatedAt ?? v.savedAt ?? '');
  s.regexOwners = mergeRecords(s.regexOwners, inc.regexOwners, mode);
  s.presetInfo = mergeRecords(s.presetInfo, inc.presetInfo ?? {}, mode, (v) => v.updatedAt ?? '');
  s.pluginInfo = mergeRecords(s.pluginInfo, inc.pluginInfo ?? {}, mode, (v) => v.updatedAt ?? '');
  s.worldSources = mergeRecords(s.worldSources, inc.worldSources ?? {}, mode, (v) => v.updatedAt ?? '');
  s.themeInfo = mergeRecords(s.themeInfo, inc.themeInfo ?? {}, mode, (v) => v.updatedAt ?? '');
  // 旧版导出的文件里没有人设文件夹：覆盖导入时也留着现在的
  if (inc.personaInfo) s.personaInfo = mergeRecords(s.personaInfo, inc.personaInfo, mode, (v) => v.updatedAt ?? '');
  saveSettings();
  // 覆盖导入：文件里的就是全部，直接写进工具箱自己的存档，不和旧的合并
  if (mode === 'overwrite') { s.deleted = {}; void syncStore(true); }
  refreshEnv();
  bump();
  toast('success', t('已导入 {n} 张卡的档案（{mode}）。', { n: Object.keys(inc.cards).length, mode: mode === 'merge' ? t('合并') : t('覆盖') }), t('角色档案'));
}

// ---------------------------------------------------------------- watch ---

let lastAvatar: string | null = null;

export function installCardsWatch(): void {
  const c = ctx();
  c.eventSource.on(c.eventTypes.CHAT_CHANGED, () => {
    archiveTarget.value = null;
    bump();
    // 换卡时导入卡里的世界书、提示插件，由 autoapply.ts 做
    lastAvatar = String(currentCharacter()?.avatar ?? '') || null;
  });
  for (const ev of [c.eventTypes.SETTINGS_UPDATED, c.eventTypes.WORLDINFO_SETTINGS_UPDATED, c.eventTypes.OAI_PRESET_CHANGED_AFTER, c.eventTypes.CHARACTER_EDITED]) {
    if (ev) c.eventSource.on(ev, bump);
  }
  // 在酒馆里改卡名，卡的文件名（avatar）也会跟着改：把档案、绑定、正则归属搬到新名字上，不然全部悄悄脱钩
  if (c.eventTypes.CHARACTER_RENAMED) {
    c.eventSource.on(c.eventTypes.CHARACTER_RENAMED, (oldAvatar: unknown, newAvatar: unknown) => {
      if (typeof oldAvatar !== 'string' || typeof newAvatar !== 'string' || !oldAvatar || oldAvatar === newAvatar) return;
      if (lastAvatar === oldAvatar) lastAvatar = newAvatar;
      relink(oldAvatar, newAvatar);
    });
  }
}
