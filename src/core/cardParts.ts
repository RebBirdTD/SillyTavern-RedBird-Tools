import type { Any } from '../st/st';
import { flattenVars } from './vars';
import { t } from '../i18n/i18n';

export type CardData = Record<string, Any>;
export const parts = ['image', 'profile', 'greetings', 'notes', 'regex', 'scripts', 'book', 'metadata'] as const;
export type Part = typeof parts[number];
export type ListPart = 'regex' | 'scripts' | 'book';
export interface Selection {
  enabled: Set<Part>;
  // 选中整个分组后，可单独保留某项的原版本。
  keep: Set<Change>;
}

export function cardData(raw: CardData): CardData {
  if (raw.data) return raw.data;
  return {
    name: raw.name ?? raw.char_name, description: raw.description ?? raw.char_persona ?? '',
    personality: raw.personality ?? '', scenario: raw.scenario ?? raw.world_scenario ?? '',
    first_mes: raw.first_mes ?? raw.char_greeting ?? '', mes_example: raw.mes_example ?? raw.example_dialogue ?? '',
    creator_notes: raw.creator_notes ?? raw.creatorcomment ?? '', creator: raw.creator ?? '',
    character_version: raw.character_version ?? '', alternate_greetings: raw.alternate_greetings ?? [],
    system_prompt: raw.system_prompt ?? '', post_history_instructions: raw.post_history_instructions ?? '',
    tags: raw.tags ?? [], extensions: raw.extensions ?? {}, character_book: raw.character_book,
  };
}

function helper(ext: CardData) {
  const h = ext.tavern_helper;
  return Array.isArray(h) ? Object.fromEntries(h) : h ?? {};
}

export function listOf(data: CardData, part: ListPart): CardData[] {
  const ext = data.extensions ?? {};
  const rows = part === 'regex' ? ext.regex_scripts : part === 'scripts'
    ? helper(ext).scripts ?? ext.TavernHelper_scripts : data.character_book?.entries;
  if (rows == null) return [];
  if (!Array.isArray(rows) || rows.some((row) => !row || typeof row !== 'object')) throw new Error(t('卡内的正则、脚本或世界书格式异常，无法对比。'));
  return rows;
}

export interface Change {
  before?: CardData;
  after?: CardData;
  label: string;
  same: boolean;
}

function entryLabel(row: CardData): string {
  return String(row.scriptName || row.comment || row.name || (row.keys ?? row.key)?.join?.(', ') || '').trim();
}

/** 脚本、正则先按 ID，再按唯一名称。世界书的数字 ID 是局部序号，不能仅凭 ID 合并两本书。 */
export function compareRows(before: CardData[], after: CardData[], book = false): Change[] {
  const pairs = new Map<CardData, CardData>();
  const taken = new Set<CardData>();
  function match(key: (row: CardData) => string) {
    const index = new Map<string, CardData | null>();
    for (const row of before) {
      if (taken.has(row)) continue;
      const k = key(row);
      if (k) index.set(k, index.has(k) ? null : row);
    }
    const counts = new Map<string, number>();
    for (const row of after) if (!pairs.has(row)) counts.set(key(row), (counts.get(key(row)) ?? 0) + 1);
    for (const row of after) {
      if (pairs.has(row)) continue;
      const k = key(row);
      const old = index.get(k);
      if (old && counts.get(k) === 1) { pairs.set(row, old); taken.add(old); }
    }
  }
  if (!book) match((r) => String(r.id ?? ''));
  else match((r) => entryLabel(r) && (r.id ?? r.uid) != null ? JSON.stringify([entryLabel(r), r.id ?? r.uid]) : '');
  match(entryLabel);
  if (book) match((r) => !entryLabel(r) ? String(r.content ?? '') : '');
  const change = (a?: CardData, b?: CardData): Change => {
    const row = b ?? a!;
    return { before: a, after: b, label: entryLabel(row) || String(row.content ?? '').slice(0, 48) || String(row.id ?? row.uid ?? '—'),
      same: !!a && !!b && JSON.stringify(a) === JSON.stringify(b) };
  };
  return [...after.map((r) => change(pairs.get(r), r)), ...before.filter((r) => !taken.has(r)).map((r) => change(r))];
}

export function compareParts(old: CardData, next: CardData) {
  const diff = (key: ListPart) => compareRows(listOf(old, key), listOf(next, key), key === 'book');
  return { regex: diff('regex'), scripts: diff('scripts'), book: diff('book') };
}

function selectedRows(rows: Change[], keep: Set<Change>) {
  return rows.flatMap((row) => (keep.has(row) ? row.before : row.after) ?? []);
}

function setScripts(ext: CardData, source: CardData, scripts: CardData[]) {
  const h = helper(ext);
  const pairs = Array.isArray(ext.tavern_helper);
  const { scripts: _, ...rest } = h;
  delete ext.TavernHelper_scripts;
  if (helper(source).scripts != null) rest.scripts = scripts;
  else if (source.TavernHelper_scripts != null) ext.TavernHelper_scripts = scripts;
  else if (scripts.length) rest.scripts = scripts;
  if (Object.keys(rest).length) ext.tavern_helper = pairs ? Object.entries(rest) : rest;
  else delete ext.tavern_helper;
}

/** 只写入明确选择的字段。卡内脚本与酒馆助手的其他设置分开处理。 */
export function composeData(old: CardData, next: CardData, changes: ReturnType<typeof compareParts>, { enabled, keep }: Selection) {
  const from = (part: Part) => enabled.has(part) ? next : old;
  const data = { ...from('metadata') };
  const ext = { ...data.extensions };
  data.extensions = ext;
  function copy(to: CardData, source: CardData, keys: string[]) {
    for (const k of keys) {
      if (Object.hasOwn(source, k)) to[k] = source[k];
      else delete to[k];
    }
  }
  copy(data, from('profile'), ['name', 'nickname', 'description', 'personality', 'scenario', 'mes_example', 'system_prompt', 'post_history_instructions']);
  copy(ext, from('profile').extensions ?? {}, ['depth_prompt', 'talkativeness']);
  copy(data, from('greetings'), ['first_mes', 'alternate_greetings', 'group_only_greetings']);
  copy(data, from('notes'), ['creator_notes', 'creator_notes_multilingual']);
  copy(data, from('book'), ['character_book']);
  copy(ext, from('book').extensions ?? {}, ['world']);
  if (old.extensions?.world) ext.world = old.extensions.world;
  const rows = (key: ListPart) => enabled.has(key) ? selectedRows(changes[key], keep) : listOf(old, key);
  const regex = rows('regex');
  if (regex.length || from('regex').extensions?.regex_scripts) ext.regex_scripts = regex;
  else delete ext.regex_scripts;
  setScripts(ext, from('scripts').extensions ?? {}, rows('scripts'));
  if (enabled.has('book') && changes.book.some((c) => keep.has(c))) {
    const entries = rows('book');
    if (entries.length || data.character_book) data.character_book = { ...(data.character_book ?? old.character_book), entries: uniqueIds(entries) };
  }
  return data;
}

/** 不同来源的条目可能复用同一序号。保留所有条目，冲突时分配空闲 ID。 */
export function uniqueIds(entries: CardData[]) {
  const reserved = new Set(entries.map((r) => r.id));
  const used = new Set<number>();
  let free = 0;
  return entries.map((r) => {
    if (Number.isSafeInteger(r.id) && r.id >= 0 && !used.has(r.id)) { used.add(r.id); return r; }
    while (reserved.has(free)) free++;
    return { ...r, id: free++ };
  });
}

/** 独立世界书以本地条目为准。保留本地 UID，仅替换明确选中的冲突、追加选中的新项。 */
export function mergeWorld(world: CardData, changes: Change[], useNew: Set<Change>) {
  const entries = { ...world.entries };
  const keys = Object.keys(entries);
  for (const key of keys) {
    const id = entries[key].uid;
    if (!Number.isSafeInteger(id) || id < 0 || String(id) !== key) throw new Error(t('世界书条目编号异常，无法合并。'));
  }
  let displayIndex = keys.length;
  let uid = 0;
  for (const change of changes) {
    if (!change.after || !useNew.has(change)) continue;
    while (Object.hasOwn(entries, uid)) uid++;
    const id = change.before?.uid ?? uid;
    entries[id] = { ...change.after, uid: id, displayIndex: change.before?.displayIndex ?? displayIndex++ };
  }
  // 酒馆编辑角色时优先使用 originalData。移除旧副本，让酒馆从合并后的 entries 重建。
  const { originalData: _, ...rest } = world;
  return { ...rest, entries };
}

export function variableShape(data: CardData, yaml?: (s: string) => unknown) {
  const paths = new Map<string, string>();
  let unknown = false;
  function add(value: Any) {
    if (!value || typeof value !== 'object') return;
    for (const [key, leaf] of flattenVars(value.stat_data ?? value)) {
      paths.set(key, Array.isArray(leaf.value) ? 'array' : leaf.value === null ? 'null' : typeof leaf.value);
    }
  }
  const ext = data.extensions ?? {};
  add(helper(ext).variables);
  add(ext.stat_data);
  for (const row of listOf(data, 'book')) {
    if (!/\[initvar\]/i.test(row.comment ?? row.name ?? '')) continue;
    const text = String(row.content ?? '').trim().replace(/^```(?:json|ya?ml)?\s*|\s*```$/gi, '');
    try {
      const parsed = yaml ? yaml(text) : JSON.parse(text);
      if (!parsed || typeof parsed !== 'object') unknown = true;
      else add(parsed);
    } catch { unknown = true; }
  }
  return { paths, unknown };
}

export function variableChanges(a: ReturnType<typeof variableShape>, b: ReturnType<typeof variableShape>) {
  const diff: string[] = [];
  for (const [key, type] of a.paths) {
    if (!b.paths.has(key)) diff.push('− ' + key);
    else if (type !== b.paths.get(key)) diff.push(`${key} · ${type} → ${b.paths.get(key)}`);
  }
  for (const key of b.paths.keys()) if (!a.paths.has(key)) diff.push('+ ' + key);
  return diff;
}
