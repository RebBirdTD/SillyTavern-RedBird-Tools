import { cardFromPng, summarizeCard } from './cardFile';
import { detectJson } from './importKind';
import { cardBookEntries, diffBooks, isHttpUrl, worldBookEntries } from './cards';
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

function isCardId(value: string): boolean {
  if (/[:\\?#]/.test(value)) return false;
  return /^(?:AICC\/)?[^/]+\/[^/]+$/.test(value)
    || /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}(?:_character[^/]*)?$/i.test(value)
    || /^[^/]+~[\da-f]{32}\.gz$/i.test(value);
}

/** 只取酒馆链接导入的下载结果。直接调用 importFromExternalUrl 会跳过预览并立即安装。 */
export async function fetchCardSource(input: string, headers: HeadersInit, signal: AbortSignal, saved = false): Promise<File> {
  const url = input.trim();
  const link = isHttpUrl(url) ? new URL(url) : null;
  if (/\s/.test(url) || (link ? link.username || link.password : !isCardId(url))) {
    throw new Error(t('请一次输入一个完整的角色卡链接或角色 ID。'));
  }
  const failed = t('无法读取角色卡。请检查链接或 ID，也可以下载后选择文件。');
  let res: Response;
  try {
    res = await fetch(link ? '/api/content/importURL' : '/api/content/importUUID', {
      method: 'POST', headers, body: JSON.stringify({ url }), signal,
    });
    // 保留浏览器读取直链的能力。酒馆请求头只能发给酒馆。
    if (res.status === 404 && link && (saved || /\.(png|json)$/i.test(link.pathname))) {
      res = await fetch(url, { credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer', signal });
    }
  } catch { throw new Error(failed); }
  if (!res.ok) throw new Error(failed);
  const kind = res.headers.get('X-Custom-Content-Type');
  if (kind && kind !== 'character') throw new Error(t('链接返回的不是角色卡，请换一个角色卡链接。'));
  const blob = await res.blob();
  const png = blob.size >= 8 && new DataView(await blob.slice(0, 4).arrayBuffer()).getUint32(0) === 0x89504e47;
  if (!png && !/^\s*\{/.test(await blob.slice(0, 512).text())) throw new Error(failed);
  return new File([blob], png ? 'source.png' : 'source.json', { type: blob.type });
}
