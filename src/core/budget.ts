/**
 * 信息流 › 额度：这一轮之前有哪些楼层没发出去，分成「隐藏的」和「没隐藏的」。
 * 隐藏的楼层（楼层上有幽灵图标）酒馆本来就不发；没隐藏却没发的，才需要找原因。
 */
import { t } from '../i18n/i18n';

/**
 * sent：这一轮发出去的楼层；hidden：发的时候隐藏着的楼层；
 * before：只看这一楼之前的（一楼都没发时，用正在生成的那一楼或聊天的长度）。
 * 第 0 楼是开场白，有的预设本来就不发：没隐藏的第 0 楼不算。
 */
export function unsentFloors(sent: number[], hidden: number[], before: number): { hidden: number[]; other: number[] } {
  // 放不下的是最早的那几楼；隐藏的哪一楼都可能是
  const end = sent.length ? Math.min(...sent) : before;
  const s = new Set(sent), h = new Set(hidden);
  const out = { hidden: hidden.filter((i) => i < before && !s.has(i)), other: [] as number[] };
  for (let i = 1; i < end; i++) if (!h.has(i)) out.other.push(i);
  return out;
}

/**
 * 最早的几楼没发出去，是不是因为放不下。酒馆从新往旧放，放不下下一楼才停，所以剩下的空间一定比那一楼小。
 * 空间还很多，就不是满了（比如预设或插件改写、去掉了那几楼）。
 * chars：没发出去的里面最新那一楼有多少字；一个字最多按 2 Token 算。旧版本记的轮次没有这个数，按上限的四分之一算。
 */
export function ranOut(context: number, reply: number, used: number, chars: number | undefined): boolean {
  if (!context) return false;
  const need = chars === undefined ? context / 4 : chars * 2 + context * 0.02;
  return context - reply - used <= need;
}

/** [1,2,3,5,8,9] → 「第 1–3、5、8–9 楼」；段太多时只写前三段。 */
export function floorsText(floors: number[]): string {
  const parts: string[] = [];
  for (let i = 0; i < floors.length; ) {
    let j = i;
    while (j + 1 < floors.length && floors[j + 1] === floors[j] + 1) j++;
    parts.push(i === j ? `${floors[i]}` : `${floors[i]}–${floors[j]}`);
    i = j + 1;
  }
  const list = parts.slice(0, 3).join(t('、'));
  return parts.length > 3 ? t('第 {list} 楼等', { list, n: floors.length }) : t('第 {list} 楼', { list, n: floors.length });
}
