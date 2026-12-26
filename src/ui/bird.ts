/**
 * 小红鸟：品牌标志，用户自己画的形状。颜色跟着文字颜色走，眼睛是挖空的，放在什么底色上都行。
 * home = 翻白眼（左上角标志、聊天里的状态行）；lost = 往回看、头上一个问号（列表是空的、搜不到）
 */
const BODY = 'M13.2 31C13.2 16 20.5 3.6 33.5 3.6 42 3.6 46 9.6 49.6 12.8 51.2 14.3 54 14.9 62.5 16.6 58 19 54.5 20.2 52.3 21 51.9 21.2 51.9 21.6 52.1 22.2 53.4 25.8 54.4 29 54.4 33 54.4 41.2 48 43.6 41.2 45.2 33.2 47.2 25.5 47.5 19.9 49.6 17 50.8 14.8 52.6 11.5 54.6 13.1 52.6 13.6 50.8 13.2 49.4 11.3 50.6 9 51 5.6 51.2 8.3 49.8 10.2 48.5 10.8 47.3 7.5 47.6 4.5 47.2.8 45.8 4 42.6 6.8 40.8 9.8 40.3 12.8 39.7 13.2 35.5 13.2 31Z';
const EYE = 'M29.1 17a6.7 6.7 0 1 0 13.4 0 6.7 6.7 0 1 0-13.4 0Z';
const LEGS = 'M30.5 45C30.3 51 29.6 54.5 29.6 57.3 29.6 59.3 31.8 58.7 34.8 57.2M38.5 44C38.5 50 39.3 58 43 58 45.5 58 46.8 57 48.2 55.3';
const FACE = {
  home: '<circle cx="37.3" cy="13.7" r="2.7"/>',
  lost: '<circle cx="31.9" cy="17.5" r="2.7"/><path d="M55.5 3.5c0-3.5 5.5-3.5 5.5 0 0 2.3-2.7 2.2-2.7 4.5M58.3 11v.1" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
};

export const birdSvg = (cls: string, face: keyof typeof FACE = 'home'): string =>
  `<svg class="rbt-bird ${cls}" viewBox="0 0 64 60" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="${BODY}${EYE}"/><path d="${LEGS}" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/>${FACE[face]}</svg>`;
