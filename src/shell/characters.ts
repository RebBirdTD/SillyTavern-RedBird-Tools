/**
 * 三栏外壳：左栏「角色」列表的数据。全部读写酒馆自己的角色数据（置顶 = 酒馆的收藏，和标签一样与原版互通）。
 * 浏览/切换角色是"导航"，放在左栏；编辑角色是专注任务，用 overlay 打开酒馆原来的编辑页。
 */
import { cancelQueued } from '../core/openQueue';
import { matchSearch } from '../core/text';
import { addedTime } from '../core/time';
import { saveFiles } from '../st/saveFile';
import { t, uiLang } from '../i18n/i18n';
import { signal } from '@preact/signals';
import { cleanPreview } from './recent';
import { canSwitchChat, charaFileName, ctx, escHtml, listThumb, loaded, openGroup, stModule, toast, type Any } from '../st/st';
import { openDrawer } from './drawers';
import { openCard, opening } from '../tools/env/autoapply';
import { cardFacts, cardInfo, extStatus, installedExtensions, requiredExtensions, worldNames } from '../tools/cards/cards';
import { trash } from '../tools/trash';
import { isFolderTag, type FolderType, type RawTag } from '../core/tagFolders';

export interface TagInfo {
  id: string;
  name: string;
  color?: string;
  /** 字的颜色（酒馆标签的第二个颜色） */
  color2?: string;
}

export interface CharItem {
  kind: 'character' | 'group';
  /** Character: avatar file name (indexes shift when ST reloads the list). Group: group id */
  ref: string;
  key: string;
  name: string;
  thumb: string;
  fav: boolean;
  note: string;
  /** 名字后面的小灰字：和酒馆角色列表一样，按酒馆设置显示版本号或作者名 */
  aux: string;
  /** 有别的卡和它同名时，大图里写的添加日期（「11/18 添加」，同一天添加的再加时间），好分清是哪一份；不同名是空的 */
  addedLabel: string;
  /** 聊天记录一共多大（酒馆「聊得最多」排序用的就是它） */
  chatSize: number;
  tags: TagInfo[];
  lastChat: number;
  added: number;
  /** 打开卡也补不上的问题（缺插件、世界书缺文件），见 listCharacters */
  problems: string[];
  hasLinks: boolean;
}

/** 「3 天前聊过」：首页列表和导入时选同名卡都用它。 */
export function lastChatText(at: number, now = Date.now()): string {
  if (!at) return t('暂无聊天');
  const day = 86400000;
  const start = new Date(now).setHours(0, 0, 0, 0);
  if (at >= start) return t('今天聊过');
  if (at >= start - day) return t('昨天聊过');
  const days = Math.floor((start - at) / day) + 1;
  if (days < 7) return t('{n} 天前聊过', { n: days });
  const d = new Date(at);
  return d.getFullYear() === new Date(now).getFullYear() ? t('{m} 月 {d} 日聊过', { m: d.getMonth() + 1, d: d.getDate() }) : t('{y} 年 {m} 月聊过', { y: d.getFullYear(), m: d.getMonth() + 1 });
}

export type CharSort = 'recent' | 'name' | 'added' | 'chats';

/** Bumped when favourites / the character list change, so the view re-reads. */
export const charsTick = signal(0);

function toTime(v: unknown): number {
  if (typeof v === 'number') return v;
  const n = Date.parse(String(v ?? ''));
  return Number.isNaN(n) ? 0 : n;
}

function isFav(ch: Any): boolean {
  const v = ch?.fav ?? ch?.data?.extensions?.fav;
  return v === true || v === 'true';
}

function tagsFor(key: string): TagInfo[] {
  const c = ctx();
  const ids: string[] = c.tagMap?.[key] ?? [];
  const all: Any[] = c.tags ?? [];
  // 有的存档里同一个标签记了两遍：只算一次
  return [...new Set(ids)].map((id) => all.find((t) => t.id === id)).filter(Boolean).map((t) => ({ id: t.id, name: t.name, color: t.color || undefined, color2: t.color2 || undefined }));
}

/** 还没聊过的角色卡，新添加的在前。左栏用：只算画一行要的几样，不像 listCharacters 每张卡都查配套 */
export type CharLine = Pick<CharItem, 'key' | 'kind' | 'ref' | 'name' | 'thumb' | 'added' | 'lastChat'>;
export function newCards(q: string): CharLine[] {
  const c = ctx();
  return ((c.characters ?? []) as Any[]).filter((ch) => !toTime(ch.date_last_chat) && (!q || matchSearch(q, String(ch.name ?? ''), cleanPreview(ch.data?.creator_notes ?? ch.creatorcomment ?? ''))))
    .map((ch) => ({ kind: 'character' as const, ref: String(ch.avatar), key: `c:${ch.avatar}`, name: String(ch.name ?? ''), thumb: listThumb(ch.avatar), added: addedTime(ch), lastChat: 0 }))
    .filter((x) => x.added).sort((a, b) => b.added - a.added);
}

export function listCharacters(): CharItem[] {
  const c = ctx();
  const installed = installedExtensions();
  const s = (c.extensionSettings?.redbird_tools ?? {}) as Any;
  const auxField = String(c.powerUserSettings?.aux_field || 'character_version');
  const chars: CharItem[] = (c.characters ?? []).map((ch: Any) => {
    const info = cardInfo(ch);
    // 只标打开卡也补不上的。打开卡时：卡里自带的世界书工具箱会自动导入，正则酒馆会问一次，脚本酒馆助手会问一次，
    // 这些都不算问题。世界书缺文件、卡里也没带一份（还没打开过的卡不知道带没带，先不标）才算
    const problems: string[] = [];
    if (info.world.state === 'missing' && cardFacts(ch) && info.world.embedded === null) problems.push(t('世界书缺文件'));
    if (requiredExtensions(info).some((e) => extStatus(e.req, installed).status !== 'enabled')) problems.push(t('缺扩展'));
    const notes = cleanPreview(ch.data?.creator_notes ?? ch.creatorcomment ?? '');
    return {
      kind: 'character' as const,
      ref: String(ch.avatar),
      key: `c:${ch.avatar}`,
      name: String(ch.name ?? ''),
      thumb: listThumb(ch.avatar),
      fav: isFav(ch),
      note: notes,
      aux: String(ch.data?.[auxField] ?? ''),
      addedLabel: '',
      chatSize: Number(ch.chat_size) || 0,
      tags: tagsFor(ch.avatar),
      lastChat: toTime(ch.date_last_chat),
      added: addedTime(ch),
      problems,
      hasLinks: !!s.cards?.[ch.avatar]?.links?.length,
    };
  });
  const groups: CharItem[] = (c.groups ?? []).map((g: Any) => ({
    kind: 'group' as const,
    ref: String(g.id),
    key: `g:${g.id}`,
    name: String(g.name ?? ''),
    thumb: g.avatar_url || 'img/five.png',
    fav: g.fav === true || g.fav === 'true',
    note: t('群组 · {n} 个角色', { n: (g.members ?? []).length }),
    aux: '',
    addedLabel: '',
    chatSize: Number(g.chat_size) || 0,
    tags: tagsFor(g.id),
    lastChat: toTime(g.date_last_chat),
    added: addedTime(g),
    problems: [],
    hasLinks: false,
  }));
  // 同名的卡写添加日期（和排序「最近添加」、左栏「11/12」同一种写法）。同名里有两张同一天添加的，就都加上时间
  const byName = new Map<string, CharItem[]>();
  for (const it of chars) byName.set(it.name, [...(byName.get(it.name) ?? []), it]);
  const thisYear = new Date().getFullYear();
  const day = (t: number) => { const d = new Date(t); return d.getFullYear() === thisYear ? `${d.getMonth() + 1}/${d.getDate()}` : `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`; };
  const time = (t: number) => { const d = new Date(t); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`; };
  for (const same of byName.values()) {
    if (same.length < 2) continue;
    const days = same.map((it) => day(it.added));
    const clash = new Set(days).size < days.length;
    same.forEach((it, i) => { if (it.added) it.addedLabel = t('{date} 添加', { date: `${days[i]}${clash ? ' ' + time(it.added) : ''}` }); });
  }
  return [...chars, ...groups];
}

export function sortCharacters(items: CharItem[], sort: CharSort): CharItem[] {
  const out = [...items];
  if (sort === 'name') out.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
  else if (sort === 'added') out.sort((a, b) => b.added - a.added);
  else if (sort === 'chats') out.sort((a, b) => b.chatSize - a.chatSize);
  else out.sort((a, b) => b.lastChat - a.lastChat);
  // Favourites always first, like ST's own list.
  return out.sort((a, b) => Number(b.fav) - Number(a.fav));
}

export function allTags(items: CharItem[]): { tag: TagInfo; count: number }[] {
  const m = new Map<string, { tag: TagInfo; count: number }>();
  for (const it of items) for (const t of it.tags) {
    const e = m.get(t.id) ?? { tag: t, count: 0 };
    e.count++;
    m.set(t.id, e);
  }
  return [...m.values()].sort((a, b) => b.count - a.count || a.tag.name.localeCompare(b.tag.name));
}

export function isCurrent(it: Pick<CharItem, 'kind' | 'ref'>): boolean {
  const c = ctx();
  if (it.kind === 'group') return c.groupId === it.ref;
  return !c.groupId && c.characters?.[c.characterId]?.avatar === it.ref;
}

export async function openCharacter(it: Pick<CharItem, 'kind' | 'ref' | 'name'>): Promise<void> {
  const c = ctx();
  try {
    if (isCurrent(it)) { cancelQueued(); return; }
    if (it.kind === 'group') {
      await opening({ name: it.name, group: it.ref }, (turn) => openGroup(it.ref, undefined, turn.shown));
    } else if (canSwitchChat()) {
      await openCard(it.ref, it.name);
    }
  } catch (e) {
    console.error('[RedBird] open character failed', e);
    toast('error', t('没能打开「{name}」。请刷新页面再试一次。', { name: it.name }));
  }
}

/** 这张卡的所有存档：先打开这张卡，再打开存档页（和顶栏「存档」是同一个页面）。 */
export async function openSaves(it: CharItem): Promise<void> {
  await openCharacter(it);
  // 换卡时会关掉开着的面板，等它关完再打开存档页
  await new Promise((r) => setTimeout(r, 400));
  // 没换到这张卡（没开成，或玩家又点了别的）：不打开，不然看的是别的卡
  if (!isCurrent(it)) return;
  const $ = window.jQuery;
  if ($) $('#option_select_chat').first().trigger('click');
  else document.getElementById('option_select_chat')?.click();
}

/** Edit = select it, then show ST's character editor as an overlay. */
export async function editCharacter(it: CharItem): Promise<void> {
  await openCharacter(it);
  if (!isCurrent(it)) return;
  openDrawer('characters');
}

export async function toggleFavorite(it: CharItem): Promise<void> {
  if (it.kind !== 'character') return;
  const c = ctx();
  const ch = charOf(it);
  if (!ch) return;
  const next = !isFav(ch);
  const res = await fetch('/api/characters/merge-attributes', {
    method: 'POST',
    headers: c.getRequestHeaders(),
    body: JSON.stringify({ avatar: ch.avatar, fav: next, data: { extensions: { fav: next } } }),
  });
  if (!res.ok) {
    toast('error', next
      ? t('没能置顶「{name}」。请刷新页面再试一次。（错误 {code}）', { name: ch.name, code: res.status })
      : t('没能取消置顶「{name}」。请刷新页面再试一次。（错误 {code}）', { name: ch.name, code: res.status }));
    return;
  }
  ch.fav = next;
  ch.data ??= {};
  ch.data.extensions ??= {};
  ch.data.extensions.fav = next;
  charsTick.value++;
}

function clickSt(selector: string): void {
  const $ = window.jQuery;
  if ($) $(selector).first().trigger('click');
  else document.querySelector<HTMLElement>(selector)?.click();
}

/** Library actions reuse ST's own buttons in the character panel. */
export function createCharacter(): void {
  openDrawer('characters');
  setTimeout(() => clickSt('#rm_button_create'), 250);
}
export function importCharacterUrl(): void {
  clickSt('#external_import_button');
}
export function createGroup(): void {
  openDrawer('characters');
  setTimeout(() => clickSt('#rm_button_group_chats'), 250);
}

// ------------------------------------------------------------ manage ---
// 删除、导出、复制都用酒馆自己的接口 / 函数，和在角色面板里做的一样。

function charOf(it: CharItem): Any | null {
  return it.kind === 'character' ? ctx().characters?.find((ch: Any) => ch.avatar === it.ref) ?? null : null;
}

/** A character as a PNG (card with picture) or JSON file, from ST's own export. Null (with a notice) when it fails. */
async function cardFile(it: CharItem, format: 'png' | 'json'): Promise<File | null> {
  const ch = charOf(it);
  if (!ch) return null;
  const res = await fetch('/api/characters/export', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ format, avatar_url: ch.avatar }) });
  if (!res.ok) { toast('error', t('没能导出「{name}」。请再试一次。（错误 {code}）', { name: ch.name, code: res.status })); return null; }
  const blob = await res.blob();
  return new File([blob], String(ch.avatar).replace(/\.png$/i, `.${format}`), { type: blob.type });
}

/** Cards fetched and saved per batch: a few hundred PNG cards held at once can run a phone out of memory. */
const EXPORT_BATCH = 20;

/** Save these characters as files, a batch at a time (one share sheet / downloads per batch, see saveFile.ts). */
export async function exportCharacters(items: CharItem[], format: 'png' | 'json' = 'png'): Promise<void> {
  for (let i = 0; i < items.length; i += EXPORT_BATCH) {
    const files: File[] = [];
    for (const it of items.slice(i, i + EXPORT_BATCH)) { const f = await cardFile(it, format); if (f) files.push(f); }
    // The player closed the share sheet: don't keep going with the rest
    if (!(await saveFiles(files))) return;
  }
}

/** Make a copy of a character (ST names the copy itself). */
export async function duplicateCharacter(it: CharItem): Promise<void> {
  const c = ctx();
  const ch = charOf(it);
  if (!ch) return;
  const res = await fetch('/api/characters/duplicate', { method: 'POST', headers: c.getRequestHeaders(), body: JSON.stringify({ avatar_url: ch.avatar }) });
  if (!res.ok) { toast('error', t('没能复制「{name}」。请再试一次。（错误 {code}）', { name: ch.name, code: res.status })); return; }
  const data = await res.json();
  await c.eventSource.emit(c.eventTypes.CHARACTER_DUPLICATED, { oldAvatar: ch.avatar, newAvatar: data.path });
  await c.getCharacters();
  charsTick.value++;
  toast('success', t('已复制一份「{name}」。', { name: ch.name }));
}

// ------------------------------------------------------------- 批量标签 ---
// 用酒馆自己的标签数据（tags / tag_map），和原版角色列表里的标签互通。

/** 一个标签在选中的这些卡上：全都有 / 有的有 / 都没有。 */
export function tagState(items: CharItem[], tagId: string): 'all' | 'some' | 'none' {
  const map = (ctx().tagMap ?? {}) as Record<string, string[]>;
  const has = items.filter((it) => it.kind === 'character' && map[it.ref]?.includes(tagId)).length;
  return has === 0 ? 'none' : has === items.length ? 'all' : 'some';
}

/** 给这些卡都加上（或都去掉）一个标签。返回 false = 没有做（标签已经不在了） */
export async function setTagOn(items: CharItem[], tagId: string, add: boolean): Promise<boolean> {
  const m = await stModule('/scripts/tags.js');
  const tag = (ctx().tags ?? []).find((t: Any) => t.id === tagId);
  // 去掉时只给真有这个标签的：酒馆的 removeTagFromMap 在没有这个标签时会误删最后一个标签
  const map = (ctx().tagMap ?? {}) as Record<string, string[]>;
  const keys = [...new Set(items.map((it) => charOf(it)?.avatar).filter(Boolean) as string[])].filter((k) => add || map[k]?.includes(tagId));
  if (!m || !tag || !keys.length) return false;
  if (add) m.addTagsToEntity?.(tag, keys);
  // 酒馆一次只去掉一个：同一个标签记了几遍的，去到没有为止
  else for (let left = keys, i = 0; left.length && i < 20; left = left.filter((k) => map[k]?.includes(tagId)), i++) m.removeTagFromEntity?.(tag, left);
  charsTick.value++;
  return true;
}

/**
 * 打开酒馆自带的「标签管理」：改名、改颜色、删除标签。酒馆没导出打开它的函数，
 * 就点酒馆页面里「查看所有标签」那个按钮（编辑角色里的 .tags_view，点击事件挂在 document 上）。
 * 窗口关掉后刷新首页，改过的名字和删掉的标签马上看得到。
 */
export function openTagManager(): void {
  const btn = document.querySelector<HTMLElement>('.tags_view');
  if (!btn) { toast('error', t('没能打开标签管理。请在「编辑角色」里点标签输入框右边的标签图标。')); return; }
  btn.click();
  let tries = 0;
  const watch = () => {
    const dlg = document.getElementById('tag_view_list')?.closest('dialog');
    if (dlg) { dlg.addEventListener('close', () => { charsTick.value++; }, { once: true }); return; }
    if (++tries < 50) setTimeout(watch, 100);
  };
  watch();
}

/** 酒馆按名字找标签时不分大小写，也不分 é 和 e：判断重名要和它一样，不然会认错 */
const sameTagName = (a: string, b: string): boolean => {
  const plain = (x: string) => String(x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  return plain(a) === plain(b);
};

/** 新建一个标签（同名的已经有了就用现有的），返回它的 id。 */
export async function createTag(name: string): Promise<string | null> {
  const n = name.trim();
  if (!n) return null;
  const m = await stModule('/scripts/tags.js');
  const list: Any[] = m?.tags ?? ctx().tags;
  if (!list) return null;
  const same = list.find((t) => t.name === n) ?? list.find((t) => sameTagName(t.name, n));
  if (same) return same.id;
  const id = crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  list.push({
    id, name: n, folder_type: m?.TAG_FOLDER_DEFAULT_TYPE ?? 'NONE', filter_state: 'UNDEFINED',
    sort_order: Math.max(0, ...list.map((t) => Number(t.sort_order) || 0)) + 1,
    is_hidden_on_character_card: false, color: '', color2: '', create_date: Date.now(),
  });
  ctx().saveSettingsDebounced?.();
  return id;
}

const rawTag = (id: string): Any => (ctx().tags ?? []).find((x: Any) => x.id === id);
/** 改了标签本身：存酒馆设置，原版角色列表跟着重画 */
async function tagChanged(): Promise<void> {
  ctx().saveSettingsDebounced?.();
  charsTick.value++;
  (await stModule('/script.js'))?.printCharactersDebounced?.();
}

/**
 * 把标签变成文件夹，或变回普通标签。
 * 酒馆的「标签作为文件夹」默认关着（换美化也会变），关着时原版列表不显示文件夹：在这里建了就顺手打开，和酒馆自己点文件夹筛选时一样。
 */
export async function setFolderType(id: string, type: FolderType): Promise<void> {
  const tag = rawTag(id);
  if (!tag) return;
  tag.folder_type = type;
  const on = document.querySelector<HTMLInputElement>('#bogus_folders');
  if (isFolderTag(tag) && on && !on.checked) { on.checked = true; on.dispatchEvent(new Event('input', { bubbles: true })); }
  await tagChanged();
}

/** 新建文件夹 = 新建一个标签再设成文件夹；同名的标签已经有了，就把它变成文件夹。返回标签 id */
export async function createFolder(name: string): Promise<string | null> {
  const id = await createTag(name);
  if (id && !isFolderTag(rawTag(id))) await setFolderType(id, 'OPEN');
  return id;
}

/** 给标签改名。和别的标签重名时不改，返回 false（酒馆按名字认标签，重名会分不清） */
export async function renameTag(id: string, name: string): Promise<boolean> {
  const tag = rawTag(id);
  if (!tag || ((ctx().tags ?? []) as Any[]).some((x) => x.id !== id && sameTagName(x.name, name))) return false;
  tag.name = name;
  await tagChanged();
  (await stModule('/scripts/tags.js'))?.applyCharacterTagsToMessageDivs?.();
  return true;
}

export const rawTags = (): RawTag[] => (ctx().tags ?? []) as RawTag[];

/** Set favourite on several characters at once. */
export async function setFavorite(items: CharItem[], fav: boolean): Promise<void> {
  for (const it of items) {
    const ch = charOf(it);
    if (ch && isFav(ch) !== fav) await toggleFavorite(it);
  }
}

/**
 * 删卡时可以一起删的世界书：这些卡绑的世界书里，没全局开着、别的卡和 user 人设也没在用的（别的卡绑的、附加的都算）。
 * 单独绑在某段聊天上的查不到，删了也能从通知里撤销。
 */
function ownWorlds(chars: Any[]): string[] {
  const gone = new Set(chars.map((x) => charaFileName(x.avatar)));
  const used = new Set<string>(loaded.worldInfo?.selected_world_info ?? []);
  for (const ch of ctx().characters ?? []) if (!gone.has(charaFileName(ch.avatar)) && ch.data?.extensions?.world) used.add(ch.data.extensions.world);
  for (const e of loaded.worldInfo?.world_info?.charLore ?? []) if (!gone.has(e.name)) for (const b of e.extraBooks ?? []) used.add(b);
  // user 人设上绑的世界书
  const pu = ctx().powerUserSettings ?? {};
  for (const d of [pu, ...Object.values(pu.persona_descriptions ?? {})] as Any[]) if (d?.persona_description_lorebook || d?.lorebook) used.add(d.persona_description_lorebook || d.lorebook);
  const have = new Set(worldNames());
  return [...new Set(chars.map((x) => String(x.data?.extensions?.world ?? '')))].filter((w) => w && have.has(w) && !used.has(w));
}

/**
 * Delete characters after one confirm. Uses ST's own deleteCharacter (it also cleans up ST's
 * per-character settings); chats are kept unless the box is ticked.
 */
export async function deleteCharacters(items: CharItem[]): Promise<boolean> {
  const c = ctx();
  const chars = items.map(charOf).filter(Boolean) as Any[];
  if (!chars.length || !c.Popup || !c.POPUP_TYPE) return false;
  // 同名的卡（比如复制出来的）后面带上文件名，免得删错
  const all: Any[] = c.characters ?? [];
  const label = (x: Any) => (all.filter((y) => y.name === x.name).length > 1 ? t('「{name}」({file})', { name: x.name, file: x.avatar }) : t('「{name}」', { name: x.name }));
  const shown = chars.slice(0, 5).map(label).join(t('、'));
  const names = chars.length > 5 ? t('{names} 等 {n} 张', { names: shown, n: chars.length }) : shown;
  const many = chars.length > 1;
  const worlds = ownWorlds(chars);
  // 中文书名之间不加分隔（「甲」「乙」），英文引号之间要加
  const list = worlds.slice(0, 3).map((w) => t('「{name}」', { name: w })).join(uiLang() === 'en' ? ', ' : '');
  const worldLabel = worlds.length > 3
    ? (many ? t('同时删除它们的世界书{list} 等 {n} 本', { list, n: worlds.length }) : t('同时删除它的世界书{list} 等 {n} 本', { list, n: worlds.length }))
    : (many ? t('同时删除它们的世界书{list}', { list }) : t('同时删除它的世界书{list}', { list }));
  const popup = new c.Popup(
    `<h3>${t('删除{names}？', { names: escHtml(names) })}</h3><p>${t('角色卡文件会被删掉，不能撤销。想留一份的话，先「导出」。')}</p>`,
    c.POPUP_TYPE.CONFIRM, '',
    { okButton: t('删除'), cancelButton: t('取消'), customInputs: [
      { id: 'rbt_del_chats', label: many ? t('同时删除它们的聊天记录') : t('同时删除它的聊天记录'), defaultState: false },
      ...(worlds.length ? [{ id: 'rbt_del_worlds', label: worldLabel, defaultState: false }] : []),
    ] },
  );
  // 两个勾选项左边对齐（酒馆默认每行各自居中，长短不一时勾选框对不齐）
  popup.dlg?.classList.add('rbt-del-popup');
  if (!(await popup.show())) return false;
  const deleteChats = !!popup.inputResults?.get('rbt_del_chats');
  const deleteWorlds = !!popup.inputResults?.get('rbt_del_worlds');
  const script = await stModule('/script.js');
  if (typeof script?.deleteCharacter !== 'function') { toast('error', t('没有删除{names}。请在酒馆原版的角色面板里删除。', { names: items.map((i) => t('「{name}」', { name: i.name })).join(t('、')) })); return false; }
  // 酒馆自己会提示「角色已删除」，这里不再重复
  const ok = await script.deleteCharacter(chars.map((x) => x.avatar), { deleteChats });
  // 世界书先备份再删，删完的通知里可以撤销
  // 一批里有没删成的：酒馆只要删成一张就算成功，所以按列表里真的没了的卡来算，留下的卡的世界书不动
  if (ok && deleteWorlds) {
    const left = new Set((ctx().characters ?? []).map((x: Any) => x.avatar));
    const own = new Set(ownWorlds(chars.filter((x) => !left.has(x.avatar))));
    const gone = worlds.filter((w) => own.has(w));
    // 酒馆的角色表单里还留着刚删的卡。删它绑着的世界书时，酒馆会把这张卡再存一次，等于又写回来：先解开表单里的绑定
    const world = document.querySelector<HTMLInputElement>('#character_world');
    const shown = document.querySelector<HTMLInputElement>('#avatar_url_pole')?.value;
    if (world && shown && !left.has(shown)) world.value = '';
    if (gone.length) await trash('world', gone);
  }
  charsTick.value++;
  return !!ok;
}

export function installCharactersWatch(): void {
  const c = ctx();
  const bump = () => { charsTick.value++; };
  for (const ev of [c.eventTypes.CHARACTER_PAGE_LOADED, c.eventTypes.CHARACTER_EDITED, c.eventTypes.CHARACTER_DELETED,
    c.eventTypes.CHARACTER_RENAMED, c.eventTypes.CHAT_CHANGED, c.eventTypes.GROUP_UPDATED, c.eventTypes.APP_READY]) {
    if (ev) c.eventSource.on(ev, bump);
  }
  c.eventSource.on(c.eventTypes.CHAT_CHANGED, () => { void rememberOpenChat(); });
}

/**
 * 刷新页面后酒馆打开的卡（「自动加载上次的聊天」），酒馆只在点它自己的角色列表时记下。
 * 从工具箱的首页、最近聊过换卡时也要记，不然刷新后会回到很早以前在酒馆列表里点过的那张。
 * 所以每次换聊天都记下现在开着的卡或群聊，和酒馆点列表时做的一样。
 */
async function rememberOpenChat(): Promise<void> {
  const c = ctx();
  const script = await stModule('/script.js');
  if (typeof script?.setActiveCharacter !== 'function' || typeof script.setActiveGroup !== 'function') return;
  if (c.groupId) {
    if (String(script.active_group) === String(c.groupId)) return;
    // 酒馆只认标签表里有的群（在酒馆里建的群都有）；没有就补一个空的，和酒馆给角色补的一样
    const tags = await stModule('/scripts/tags.js');
    if (tags?.tag_map && !(c.groupId in tags.tag_map)) tags.tag_map[c.groupId] = [];
    script.setActiveGroup(c.groupId);
  } else {
    const ch = c.characters?.[Number(c.characterId)];
    if (!ch || script.active_character === ch.avatar) return;
    script.setActiveCharacter(ch.avatar);
  }
  c.saveSettingsDebounced();
}
