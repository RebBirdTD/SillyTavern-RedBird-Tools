import { cardFromPng, summarizeCard } from './cardFile';
import { detectJson } from './importKind';
import { cardBookEntries, diffBooks, worldBookEntries } from './cards';
import { t } from '../i18n/i18n';
import { compareVersion } from './version';
import type { ImportItem } from '../tools/importer';
import { cardData, type CardData } from './cardParts';
import { withCardData } from './cardPng';

export function cardVersionChange(from = '', to = ''): number | null {
  const numeric = /^v?\d+(?:\.\d+)*$/i;
  if (!numeric.test(from) || !numeric.test(to)) return null;
  return Math.sign(compareVersion(to.replace(/^v/i, ''), from.replace(/^v/i, '')));
}

/** 从首页指定目标，不参与普通导入的同名匹配。 */
export async function prepareCardUpdate(file: File, avatar: string, world?: Parameters<typeof worldBookEntries>[0]) {
  if (!avatar.endsWith('.png') || avatar.indexOf('.png') !== avatar.length - 4 || avatar === '.png') throw new Error(t('原角色卡文件名异常，请先在酒馆中重命名。'));
  const invalid = t('请选择有效的 PNG 或 JSON 角色卡。');
  let raw;
  try {
    if (/\.png$/i.test(file.name)) raw = cardFromPng(new Uint8Array(await file.arrayBuffer()));
    else if (/\.json$/i.test(file.name)) raw = JSON.parse(await file.text());
  } catch { throw new Error(invalid); }
  const data = raw?.data ?? raw;
  const card = summarizeCard(raw);
  if (!card || detectJson(raw) !== 'character' || typeof (data?.name ?? data?.char_name) !== 'string'
    || ![data.first_mes, data.description, data.personality, data.char_persona, data.char_greeting].some((v) => typeof v === 'string')) {
    throw new Error(invalid);
  }
  const item: ImportItem = { file, kind: 'character', title: card.name, card, replace: avatar, activate: false, author: '', notes: '', linkLabel: '', url: '' };
  const book = data.character_book;
  const diff = world && Array.isArray(book?.entries) && book.entries.length
    ? diffBooks(cardBookEntries(book), worldBookEntries(world)) : null;
  return { item, card, diff, raw, data: cardData(raw), world };
}

export type PreparedCard = Awaited<ReturnType<typeof prepareCardUpdate>>;

export async function updateItem(source: PreparedCard, data: CardData, image: boolean): Promise<ImportItem> {
  // V1 镜像字段也要与 data 一致，避免旧版读取器拿到未选中的内容。
  const { name, description, personality, scenario, first_mes, mes_example, creator_notes, creator, tags } = data;
  const json = JSON.stringify({
    spec: source.raw.spec ?? 'chara_card_v2', spec_version: source.raw.spec_version ?? '2.0',
    name, description, personality, scenario, first_mes, mes_example, creatorcomment: creator_notes, creator, tags, data,
  });
  const file = image ? await withCardData(source.item.file, json)
    : new File([json], 'update.json', { type: 'application/json' });
  return { ...source.item, file, title: name, card: summarizeCard({ data })! };
}

/** 只在用户点了检查时请求直链，不带酒馆的登录信息。 */
export async function fetchCardSource(url: string): Promise<File> {
  const res = await fetch(url, { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  const png = new DataView(await blob.slice(0, 4).arrayBuffer()).getUint32(0) === 0x89504e47;
  return new File([blob], png ? 'source.png' : 'source.json', { type: blob.type });
}
