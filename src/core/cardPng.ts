import { t } from '../i18n/i18n';

// PNG 的 CRC 覆盖块类型和内容，不包含长度。
function textBlock(json: string) {
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  const content = new TextEncoder().encode('tEXtchara\0' + btoa(binary));
  const block = new Uint8Array(content.length + 8);
  const view = new DataView(block.buffer);
  view.setUint32(0, content.length - 4);
  block.set(content, 4);
  const table = new Uint32Array(256);
  for (let i = 0; i < table.length; i++) {
    let n = i;
    for (let b = 0; b < 8; b++) n = (n >>> 1) ^ (n & 1 ? 0xedb88320 : 0);
    table[i] = n;
  }
  let crc = -1;
  for (const byte of content) crc = (crc >>> 8) ^ table[(crc ^ byte) & 255];
  view.setUint32(block.length - 4, ~crc);
  return block;
}

/** 保持原始图像块。移除两种旧卡数据，写入一份新数据交给酒馆重新封装。 */
export async function withCardData(image: File, json: string): Promise<File> {
  const view = new DataView(await image.arrayBuffer());
  const decoder = new TextDecoder();
  const parts: Blob[] = [image.slice(0, 8)];
  let pixels = false;
  for (let pos = 8; pos + 12 <= image.size;) {
    const end = pos + view.getUint32(pos) + 12;
    if (end > image.size) break;
    const type = view.getUint32(pos + 4);
    if (type === 0x49444154) pixels = true; // IDAT
    if (type === 0x49454e44 && pixels) { // IEND
      return new File([...parts, textBlock(json), image.slice(pos, end)], image.name, { type: 'image/png' });
    }
    const isCard = type === 0x74455874 && /^(chara|ccv3)\0/i.test(decoder.decode(new Uint8Array(view.buffer, pos + 8, 6)));
    if (!isCard) parts.push(image.slice(pos, end));
    pos = end;
  }
  throw new Error(t('请选择有效的 PNG 或 JSON 角色卡。'));
}
