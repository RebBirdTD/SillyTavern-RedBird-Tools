/** 酒馆的各种时间写法 → 毫秒；认不出是 0 */
export function parseTime(v: unknown): number {
  if (typeof v === 'number') return v;
  const s = String(v ?? '');
  const n = Date.parse(s);
  if (!Number.isNaN(n)) return n;
  // ST's humanized format: "2025-12-8 @23h 24m 28s 574ms"
  const m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})\s*@\s*(\d{1,2})h\s*(\d{1,2})m(?:\s*(\d{1,2})s)?/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0)).getTime();
  return 0;
}

/**
 * 这张卡（或群聊）是什么时候添加的，和酒馆角色列表的「最新」用同一个时间：create_date，导入和新建时写成当时。
 * date_added 不能先用：那是卡片文件上次被改动的时间，收藏、编辑、开新聊天都会改到。
 */
export function addedTime(x: { create_date?: unknown; date_added?: unknown }): number {
  return parseTime(x.create_date) || parseTime(x.date_added);
}
