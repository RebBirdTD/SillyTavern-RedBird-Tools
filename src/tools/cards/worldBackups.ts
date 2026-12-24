/**
 * 全局工具箱 › 备份 › 世界书备份：列出备份、用备份恢复。
 * 备份有两种（cards.ts 里存）：替换世界书前存的整本世界书，和用世界书更新角色卡前存的卡里那份（文件里有 character_book）。
 * 恢复前把现在的版本也备份一次，恢复错了还能再换回来。
 */
import { signal } from '@preact/signals';
import { t } from '../../i18n/i18n';
import { backupTime } from '../../core/cards';
import { confirmText, ctx, loaded, saveSettings, settings, toast, type Any } from '../../st/st';
import { refreshEnv } from '../env/env';
import { archiveVersion, backupCardBook, backupWorld, ensureFullCharacter, entryCount, findChar, worldNames } from './cards';

export type WorldBackup = { file: string; world: string; at: string; card?: string; n?: number };

/** 备份文件还在不在：读到 404 才算不在；网络出错、登录过期等读不到的不算，下次打开再查 */
const missing = new Set<string>();
/** 查过一批文件后加一，列表重画 */
export const backupInfoTick = signal(0);
const url = (file: string) => `/user/files/${encodeURIComponent(file)}`;

type Read = { data: Any } | 'missing' | 'error';
async function readBackup(file: string): Promise<Read> {
  try {
    const res = await fetch(url(file), { cache: 'no-cache' });
    if (res.status === 404) return 'missing';
    if (!res.ok) return 'error';
    return { data: await res.json() };
  } catch {
    return 'error';
  }
}

/** 全部备份，最新的在前 */
export function worldBackups(): WorldBackup[] {
  return settings().worldBackups.slice().reverse();
}

export function backupMissing(file: string): boolean {
  return missing.has(file);
}

/**
 * 打开列表时查一遍：新的备份（记了条目数）只问文件在不在，不下载；
 * 0.6.76 以前的备份没记是哪种、几条，第一次读一下整个文件，把这两样补记进设置，以后也只问在不在。
 * 一次最多查 4 个，备份多、文件大时不会一下子全下。
 */
export async function loadBackupInfos(list: WorldBackup[]): Promise<void> {
  const all = settings().worldBackups;
  let dirty = false;
  const queue = list.filter((b) => !missing.has(b.file));
  const work = async () => {
    for (let b = queue.shift(); b; b = queue.shift()) {
      if (b.n !== undefined) {
        try {
          const res = await fetch(url(b.file), { method: 'HEAD', cache: 'no-cache' });
          if (res.status === 404) missing.add(b.file);
        } catch { /* 查不到就当还在，恢复时再说 */ }
        continue;
      }
      const r = await readBackup(b.file);
      if (r === 'missing') missing.add(b.file);
      else if (r !== 'error') {
        const e = all.find((x) => x.file === b!.file);
        if (e) {
          if (r.data.character_book) { e.card = String(r.data.rbtBackupOf ?? ''); e.n = entryCount(r.data.character_book.entries); }
          else e.n = entryCount(r.data.entries);
          dirty = true;
        }
      }
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  if (dirty) saveSettings();
  backupInfoTick.value++;
}

/** 卡的名字（卡删了用备份里记的世界书名） */
export function backupCardName(b: WorldBackup): string {
  return findChar(b.card ?? '')?.char?.name ?? b.world;
}

/** 卡里那份的备份，这张卡现在绑着的世界书。绑着时酒馆每次保存这张卡都会用那本世界书重写卡里的，单独恢复留不住。 */
export function cardBoundWorld(b: WorldBackup): string {
  return findChar(b.card ?? '')?.char?.data?.extensions?.world ?? '';
}

let restoring = false;

export async function restoreBackup(b: WorldBackup): Promise<void> {
  if (restoring) return;
  restoring = true;
  try {
    const r = await readBackup(b.file);
    if (r === 'missing') {
      missing.add(b.file);
      backupInfoTick.value++;
      toast('error', t('备份文件已不在，没能恢复。'));
      return;
    }
    if (r === 'error') {
      toast('error', t('没能读取备份文件。请再试一次。'));
      return;
    }
    if (r.data.character_book) await restoreCard(b, r.data);
    else await restoreWorld(b, r.data);
  } finally {
    restoring = false;
  }
}

// 酒馆的 saveWorldInfo 会先改缓存，即使写入失败。收到成功响应后再刷新。
export async function writeWorld(name: string, book: Any): Promise<void> {
  const wi = loaded.worldInfo;
  if (!wi?.loadWorldInfo) throw new Error(t('读不到酒馆的世界书功能'));
  const res = await fetch('/api/worldinfo/edit', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ name, data: book }) });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  wi.worldInfoCache?.delete?.(name);
  await wi.updateWorldInfoList?.();
  wi.reloadEditor?.(name);
  void ctx().eventSource?.emit?.(ctx().eventTypes?.WORLDINFO_UPDATED, name, book);
  refreshEnv();
  archiveVersion.value++;
}

async function restoreWorld(b: WorldBackup, data: Any): Promise<void> {
  const name = b.world;
  const { rbtBackupOf: _, ...book } = data;
  const n = entryCount(book.entries);
  const wi = loaded.worldInfo;
  const exists = worldNames().includes(name);
  const time = backupTime(b.at);
  let body = t('这本世界书已删除。恢复后会重新创建它（{n} 条），不会自动绑定到角色卡。', { n });
  if (exists) {
    const cur = await wi?.loadWorldInfo?.(name);
    body = t('换回 {time} 备份的版本（{n} 条）。现在的版本（{m} 条）会先自动备份，恢复后也能再换回来。', { time, n, m: entryCount(cur?.entries) });
  }
  if (!await confirmText(t('恢复世界书「{name}」？', { name }), body, t('恢复'))) return;
  try {
    if (!wi?.loadWorldInfo) throw new Error(t('读不到酒馆的世界书功能'));
    if (exists) await backupWorld(name);
    await writeWorld(name, book);
    toast('success', exists ? t('已恢复世界书「{name}」。恢复前的版本已备份。', { name }) : t('已恢复世界书「{name}」。', { name }));
  } catch (e) {
    toast('error', t('没能恢复世界书「{name}」。请再试一次。（{msg}）', { name, msg: String((e as Error)?.message ?? e) }));
  }
}

/** 和酒馆服务器的 deepMerge 一样：对象逐层合并，数组和其他值整个换掉。让内存里的卡和磁盘上的一样。 */
function mergeLikeServer(target: Any, source: Any): Any {
  if (!target || typeof target !== 'object' || Array.isArray(target)) return source;
  const out: Any = { ...target };
  for (const [k, v] of Object.entries(source ?? {})) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k]) ? mergeLikeServer(out[k], v) : v;
  }
  return out;
}

async function restoreCard(b: WorldBackup, data: Any): Promise<void> {
  const avatar = String(data.rbtBackupOf ?? '');
  try {
    await ensureFullCharacter(avatar);
  } catch { /* 读不到完整的卡，下面按找不到处理 */ }
  const f = findChar(avatar);
  if (!f) {
    toast('error', t('角色卡已删除，没能恢复。'));
    return;
  }
  const card = f.char.name;
  const bound = f.char.data?.extensions?.world ?? '';
  if (bound) {
    toast('error', t('「{card}」绑定了世界书「{world}」，卡里的世界书会跟着它变，没有恢复。', { card, world: bound }));
    return;
  }
  const book = data.character_book;
  const n = entryCount(book.entries);
  const time = backupTime(b.at);
  const old = f.char.data?.character_book;
  const body = old
    ? t('卡里的世界书换回 {time} 备份的版本（{n} 条）。现在卡里的版本会先自动备份。以后导出或分享这张卡，带的是恢复后的版本。', { time, n })
    : t('卡里的世界书换回 {time} 备份的版本（{n} 条）。以后导出或分享这张卡，带的是恢复后的版本。', { time, n });
  if (!await confirmText(t('恢复「{card}」卡里的世界书？', { card }), body, t('恢复'))) return;
  try {
    if (old) await backupCardBook(avatar, b.world, old);
    const res = await fetch('/api/characters/merge-attributes', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ avatar, data: { character_book: book } }) });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    const merged = mergeLikeServer(old, book);
    if (f.char.data) f.char.data.character_book = merged;
    // 酒馆下次保存这张卡时用 json_data 打底（和它自己的 writeExtensionField 一样），不改的话会把旧的写回去
    if (f.char.json_data) {
      try {
        const j = JSON.parse(f.char.json_data);
        j.data = { ...(j.data ?? {}), character_book: merged };
        f.char.json_data = JSON.stringify(j);
        if (Number(ctx().characterId) === f.chid) {
          const el = document.getElementById('character_json_data') as HTMLTextAreaElement | null;
          if (el) el.value = f.char.json_data;
        }
      } catch { /* json_data 坏了就不动它 */ }
    }
    refreshEnv();
    archiveVersion.value++;
    toast('success', old ? t('已恢复「{card}」卡里的世界书。恢复前的版本已备份。', { card }) : t('已恢复「{card}」卡里的世界书。', { card }));
  } catch (e) {
    toast('error', t('没能恢复「{card}」卡里的世界书。请再试一次。（{msg}）', { card, msg: String((e as Error)?.message ?? e) }));
  }
}
