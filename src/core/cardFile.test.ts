import { describe, expect, it } from 'vitest';
import { cardBaseName, safeCardFile, cardFromPng, entryPrints, looksLikeCardBook, pngFileText, summarizeCard, worldEntryCount, worldEntryPrints } from './cardFile';

/** A minimal PNG: signature + one tEXt chunk per entry + IEND (CRCs are not checked). */
function png(chunks: Record<string, string>): Uint8Array {
  const parts: number[] = [137, 80, 78, 71, 13, 10, 26, 10];
  const chunk = (type: string, data: number[]) => {
    const len = data.length;
    parts.push((len >>> 24) & 255, (len >>> 16) & 255, (len >>> 8) & 255, len & 255);
    for (const ch of type) parts.push(ch.charCodeAt(0));
    parts.push(...data, 0, 0, 0, 0);
  };
  for (const [k, v] of Object.entries(chunks)) chunk('tEXt', [...k].map((c) => c.charCodeAt(0)).concat([0], [...v].map((c) => c.charCodeAt(0))));
  chunk('IEND', []);
  return new Uint8Array(parts);
}
const file = (b: Uint8Array) => new Blob([b as BlobPart]);
const b64 = (o: unknown) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o))));

describe('PNG cards', () => {
  const v2 = { spec: 'chara_card_v2', data: { name: '回响之城', first_mes: '你好', character_book: { name: '回响之城', entries: [{}, {}, {}] }, extensions: { regex_scripts: [{}, {}] } } };

  it('reads tEXt chunks and the embedded card (with Chinese text)', async () => {
    const bytes = png({ chara: b64(v2) });
    expect(Object.keys(await pngFileText(file(bytes)))).toEqual(['chara']);
    expect(summarizeCard(await cardFromPng(file(bytes)))).toMatchObject({ name: '回响之城', bookName: '回响之城', bookEntries: 3, regexCount: 2 });
  });

  it('prefers ccv3 over chara', async () => {
    const bytes = png({ chara: b64({ name: '旧' }), ccv3: b64({ data: { name: '新' } }) });
    expect(summarizeCard(await cardFromPng(file(bytes)))?.name).toBe('新');
  });

  it('reads cards SillyTavern reads: keyword in any case, URL-safe or unpadded base64', async () => {
    const urlSafe = b64(v2).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    expect(summarizeCard(await cardFromPng(file(png({ Chara: b64(v2) }))))?.name).toBe('回响之城');
    expect(summarizeCard(await cardFromPng(file(png({ chara: urlSafe }))))?.name).toBe('回响之城');
    expect(summarizeCard(await cardFromPng(file(png({ chara: b64(v2).replace(/(.{60})/g, '$1\n') }))))?.name).toBe('回响之城');
  });

  it('returns nothing for a non-PNG or a PNG without card data', async () => {
    expect(await cardFromPng(file(new Uint8Array([1, 2, 3])))).toBeNull();
    expect(await cardFromPng(file(png({ Comment: 'hi' })))).toBeNull();
  });

  it('finds the card behind many megabytes of picture, wherever the pieces fall', async () => {
    const part = (type: string, data: Uint8Array) => { const h = new Uint8Array(8); new DataView(h.buffer).setUint32(0, data.length); for (let i = 0; i < 4; i++) h[4 + i] = type.charCodeAt(i); return [h, data, new Uint8Array(4)]; };
    const text = new TextEncoder().encode(`chara\0${btoa(JSON.stringify({ data: { name: 'Big', first_mes: 'x'.repeat(900_000) } }))}`);
    const end = part('IEND', new Uint8Array());
    for (const size of [8192, 1024 * 1024 - 20, 5_000_003]) {
      const idat = Array.from({ length: Math.ceil(5_000_000 / size) }, () => part('IDAT', new Uint8Array(size))).flat();
      const big = new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), ...idat, ...part('tEXt', text), ...end] as BlobPart[]);
      expect(summarizeCard(await cardFromPng(big))?.name).toBe('Big');
      expect(await cardFromPng(big.slice(0, big.size - 400_000))).toBeNull();
    }
  });
});

describe('matching a worldbook file to the card', () => {
  const card = { name: 'A', bookName: '回响之城 设定', bookEntries: 40, regexCount: 0 };
  it('same name, or about the same size, means probably the same book', () => {
    expect(looksLikeCardBook(card, '回响之城_设定', 10)).toBe(true);
    expect(looksLikeCardBook(card, '别的书', 40)).toBe(true);
    expect(looksLikeCardBook(card, '别的书', 12)).toBe(false);
    expect(looksLikeCardBook({ ...card, bookEntries: 0 }, '回响之城 设定', 40)).toBe(false);
  });
  it('a different name needs most entries to be the same, not just a similar count', () => {
    const e = (comment: string, key: string[]) => ({ comment, key, keys: key });
    const own = [e('雾港', ['雾港']), e('灯塔', ['灯塔']), e('来信', ['信'])];
    const c = { name: '雾港来信', bookName: '雾港来信', bookEntries: 3, bookPrints: entryPrints(own), regexCount: 0 };
    // 附加的另一本，2 条，内容不同：不是卡里那本
    expect(looksLikeCardBook(c, '雾港 · 人物补充', 2, worldEntryPrints({ entries: { 0: e('林探长', ['林']), 1: e('船长', ['船']) } }))).toBe(false);
    // 改了名、内容一样：是卡里那本
    expect(looksLikeCardBook(c, '雾港导出版', 3, worldEntryPrints({ entries: own }))).toBe(true);
    // 没有指纹：条数必须一样
    expect(looksLikeCardBook({ ...c, bookPrints: undefined }, '别的', 2)).toBe(false);
  });
  it('counts entries in both object and array form', () => {
    expect(worldEntryCount({ entries: { 0: {}, 1: {} } })).toBe(2);
    expect(worldEntryCount({ entries: [{}] })).toBe(1);
  });
});

describe('cardBaseName', () => {
  it('drops version suffixes', () => {
    for (const n of ['顾延 v2', '顾延V2.1', '顾延（重制版）', '【更新】顾延', '顾延 第二版', '顾延 1.5', '顾延_ver 3', '顾延最终版', '顾延']) expect(cardBaseName(n), n).toBe('顾延');
    expect(cardBaseName('Seven of Nine v1.2')).toBe('sevenofnine');
  });
  it('keeps different characters apart', () => {
    expect(cardBaseName('小明的妹妹')).not.toBe(cardBaseName('小明'));
    expect(cardBaseName('Nova2')).toBe('nova2');
    expect(cardBaseName('v2')).toBe('');
  });
});

describe('safeCardFile', () => {
  it('accepts names SillyTavern keeps as they are', () => {
    for (const n of ['顾延.png', 'Seven of Nine.png', '100%女友.png', 'a.b.png']) expect(safeCardFile(n), n).toBe(true);
  });
  it('rejects names that would be saved over another card', () => {
    for (const n of ['A.pngB.png', 'Alice..png', 'Alice .png', 'a:b.png', 'x.webp', '.png', 'con.png', '.Alice.png', `${'长'.repeat(90)}.png`]) expect(safeCardFile(n), n).toBe(false);
  });
});
