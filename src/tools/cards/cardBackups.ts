import { signal } from '@preact/signals';
import { ctx } from '../../st/st';
import { t } from '../../i18n/i18n';
import { cardFromPng, summarizeCard } from '../../core/cardFile';
import { cardFile, type CharItem } from '../../shell/characters';

export const backupTick = signal(0);
const accountKey = 'rbt_card_backup_id';
// 只列键就能显示历史版本，不把所有 PNG 读进内存。
export type CardBackup = [at: string, avatar: string, name: string, version: string];

async function store<T>(mode: IDBTransactionMode, action: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const storage = ctx().accountStorage;
  if (!storage.getItem(accountKey)) storage.setItem(accountKey, crypto.getRandomValues(new Uint32Array(4)).join('-'));
  const id = storage.getItem(accountKey);
  if (!id) throw new Error(t('无法识别当前酒馆账号'));
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(`rbt-cards-${id}`, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('cards');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('cards', mode);
      tx.onabort = () => reject(tx.error);
      const req = action(tx.objectStore('cards'));
      tx.oncomplete = () => resolve(req.result);
    });
  } finally { db.close(); }
}

export async function backupCard(target: CharItem): Promise<void> {
  const png = await cardFile(target, 'png');
  const card = png && summarizeCard(cardFromPng(new Uint8Array(await png.arrayBuffer())));
  if (!png || !card || card.name !== target.name) throw new Error(t('无法验证原角色卡，请刷新后重试。'));
  const key: CardBackup = [new Date().toISOString(), target.ref, card.name, card.version ?? ''];
  await store('readwrite', (s) => s.add(png, key));
  backupTick.value++;
}

export async function listCardBackups(): Promise<CardBackup[]> {
  if (!ctx().accountStorage?.getItem(accountKey)) return [];
  const keys = await store('readonly', (s) => s.getAllKeys());
  return keys.reverse() as CardBackup[];
}

export async function readCardBackup(key: CardBackup): Promise<File> {
  const blob = await store('readonly', (s) => s.get(key));
  if (!(blob instanceof Blob)) throw new Error(t('备份文件已不在'));
  return new File([blob], key[1], { type: 'image/png' });
}

export async function deleteCardBackup(key: CardBackup): Promise<void> {
  await store('readwrite', (s) => s.delete(key));
  backupTick.value++;
}
