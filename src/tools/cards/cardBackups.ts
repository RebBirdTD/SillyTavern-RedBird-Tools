/**
 * 更新角色卡前，把原来那张卡（整个 PNG）存一份到 data/<用户>/user/files。
 * 全局工具箱 › 备份 › 角色卡备份：列出来、恢复。恢复走和更新一样的步骤（importHooks.ts），所以聊天记录也不动。
 */
import { signal } from '@preact/signals';
import { cardFromPng } from '../../core/cardFile';
import { backupTime } from '../../core/cards';
import { t } from '../../i18n/i18n';
import { confirmText, ctx, saveSettings, settings, toast, type Any } from '../../st/st';
import { refreshEnv } from '../env/env';
import { importHooks } from '../importHooks';
import { runImport } from '../importer';
import { archiveVersion, bytesToBase64, findChar } from './cards';

export type CardBackup = { file: string; avatar: string; name: string; to: string; at: string };

/** 一张卡几 MB：每张只留最近几份 */
const KEEP = 3;

/** 已经不在的备份文件 */
const missing = new Set<string>();
/** 查过一遍后加一，列表重画 */
export const cardBackupTick = signal(0);

/** 全部备份，最新的在前 */
export const cardBackups = (): CardBackup[] => settings().cardBackups.slice().reverse();
export const cardBackupMissing = (file: string): boolean => missing.has(file);

/** 打开列表时一次问完哪些文件还在。问不到就当都在，恢复时再说。 */
export async function checkCardBackups(list: CardBackup[]): Promise<void> {
  if (!list.length) return;
  try {
    const res = await fetch('/api/files/verify', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ urls: list.map((b) => `/user/files/${b.file}`) }) });
    if (!res.ok) return;
    const have = await res.json();
    for (const b of list) if (have[`/user/files/${b.file}`] === false) missing.add(b.file);
    cardBackupTick.value++;
  } catch { /* 同上 */ }
}

function fileName(avatar: string, at: Date): string {
  let h = 0;
  for (const ch of avatar) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return `rbt-card-backup-${at.toISOString().replace(/\D/g, '')}-${h.toString(36)}.png`;
}

/** 备份这张卡现在的样子。返回它绑定的世界书名（没有是空的）。存不下来就报错，调用的地方不能再往下更新。 */
export async function backupCard(avatar: string, to: string): Promise<string> {
  const got = await fetch(`/characters/${encodeURIComponent(avatar)}`, { cache: 'no-cache' });
  if (!got.ok) throw new Error(String(got.status));
  const bytes = new Uint8Array(await got.arrayBuffer());
  const card = cardFromPng(bytes) as Any;
  if (!card) throw new Error('not a card');
  const at = new Date();
  const file = fileName(avatar, at);
  const res = await fetch('/api/files/upload', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ name: file, data: bytesToBase64(bytes) }) });
  if (!res.ok) throw new Error(String(res.status));
  const d = card.data ?? card;
  settings().cardBackups.push({ file, avatar, name: String(d.name ?? findChar(avatar)?.char?.name ?? avatar), to, at: at.toISOString() });
  saveSettings();
  return String(d.extensions?.world ?? '');
}

/** 更新前逐张备份（一次只在内存里放一张）。`failed`：没备份成、不能更新的。 */
export async function backupCards(list: { avatar: string; to: string }[]): Promise<{ worlds: Map<string, string>; failed: Set<string> }> {
  const worlds = new Map<string, string>();
  const failed = new Set<string>();
  for (const { avatar, to } of list) {
    if (worlds.has(avatar) || failed.has(avatar)) continue;
    try { worlds.set(avatar, await backupCard(avatar, to)); } catch (e) { failed.add(avatar); console.warn('[RedBird] could not back up', avatar, e); }
  }
  return { worlds, failed };
}

/** 更新成功后再清理：这几张卡只留最近几份。删不掉的留在列表里，下次再删。 */
export async function pruneCardBackups(avatars: Iterable<string>): Promise<void> {
  const s = settings();
  for (const avatar of new Set(avatars)) {
    for (const b of s.cardBackups.filter((x) => x.avatar === avatar).slice(0, -KEEP)) {
      try {
        const res = await fetch('/api/files/delete', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ path: `/user/files/${b.file}` }) });
        if (res.ok || res.status === 404) s.cardBackups = s.cardBackups.filter((x) => x.file !== b.file);
      } catch { /* 下次再删 */ }
    }
  }
  saveSettings();
  archiveVersion.value++;
}

let restoring = false;

export async function restoreCardBackup(b: CardBackup): Promise<void> {
  if (restoring) return;
  restoring = true;
  const title = t('角色卡备份');
  const fail = () => toast('error', t('没能恢复「{name}」。请再试一次。', { name: b.name }), title);
  try {
    const now = findChar(b.avatar)?.char;
    const time = backupTime(b.at);
    if (!await confirmText(t('恢复角色卡「{name}」？', { name: b.name }), now
      ? t('「{now}」会换回 {time} 备份的版本，聊天记录和绑定的世界书不变。现在的版本会先自动备份。', { now: now.name, time })
      : t('这张卡已删除。恢复后会重新创建它。'), t('恢复'))) return;
    const res = await fetch(`/user/files/${encodeURIComponent(b.file)}`, { cache: 'no-cache' });
    if (res.status === 404) { missing.add(b.file); cardBackupTick.value++; toast('error', t('备份文件已不在，没能恢复。'), title); return; }
    if (!res.ok) { fail(); return; }
    const file = new File([await res.blob()], b.avatar, { type: 'image/png' });
    const { worlds, failed } = now ? await backupCards([{ avatar: b.avatar, to: '' }]) : { worlds: new Map<string, string>(), failed: new Set<string>() };
    if (failed.size) { toast('error', t('没有恢复「{name}」，因为现在的版本没能备份。请再试一次。', { name: b.name }), title); return; }
    const [done] = await runImport([{ file, kind: 'character', title: b.name, replace: b.avatar, activate: false, author: '', linkLabel: '', url: '', notes: '' }], await importHooks([b.avatar], worlds));
    if (!done?.name) { if (!done?.failed) fail(); return; }
    await pruneCardBackups([b.avatar]);
    refreshEnv();
    toast('success', t('已恢复「{name}」。', { name: b.name }), title);
  } catch (e) {
    console.warn('[RedBird] could not restore card', b.avatar, e);
    fail();
  } finally {
    restoring = false;
  }
}
