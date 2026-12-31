import { expect, it } from 'vitest';
import { menuLeft } from './menuLeft';

it('小按钮：菜单和按钮右边对齐', () => {
  expect(menuLeft({ left: 540, right: 606 }, 180)).toBe(426);
});
it('靠左的文字、或往左会伸出窗口：左边对齐', () => {
  expect(menuLeft({ left: 300, right: 420 }, 180, true)).toBe(300);
  expect(menuLeft({ left: 100, right: 166 }, 180)).toBe(100);
});
