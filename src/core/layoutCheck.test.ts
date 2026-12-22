import { describe, expect, it, vi } from 'vitest';

vi.mock('../i18n/i18n', () => ({ t: (zh: string, v?: Record<string, string | number>) => zh.replace(/\{(\w+)\}/g, (_m, k: string) => String(v?.[k])) }));

import { safeSelector, safeValue, wrongParts, type Boxes, type LayoutState } from './layoutCheck';

const box = (left: number, top: number, width: number, height: number) => ({ left, top, width, height });
const desk: LayoutState = { w: 1280, h: 800, phone: false, collapsed: false, home: false };
const good: Boxes = { left: box(0, 0, 260, 800), nav: box(260, 0, 1020, 48), sheld: box(260, 48, 1020, 752), chat: box(260, 48, 1020, 650), form: box(260, 698, 1020, 102) };
const phone: LayoutState = { w: 390, h: 844, phone: true, collapsed: false, home: false };
const goodPhone: Boxes = { nav: box(0, 0, 390, 52), sheld: box(0, 52, 390, 792), chat: box(0, 52, 390, 700), form: box(0, 752, 390, 92) };

describe('wrongParts', () => {
  it('正常的都不报：聊天栏收窄居中、左栏收起、首页、工具箱开着、手机全屏面板、差一两个像素', () => {
    expect(wrongParts(desk, good)).toEqual([]);
    expect(wrongParts(desk, { ...good, sheld: box(400, 48, 740, 752), chat: box(400, 48, 740, 650), form: box(400, 698, 740, 102) })).toEqual([]);
    expect(wrongParts({ ...desk, collapsed: true }, { nav: box(0, 0, 1280, 48), sheld: box(0, 48, 1280, 752), chat: box(0, 48, 1280, 650), form: box(0, 698, 1280, 102) })).toEqual([]);
    expect(wrongParts({ ...desk, home: true }, { left: good.left, nav: good.nav })).toEqual([]);
    expect(wrongParts(desk, { left: good.left, nav: box(260, 0, 580, 48), sheld: box(260, 48, 580, 752), chat: box(260, 48, 580, 650), form: box(260, 698, 580, 102), dock: box(840, 0, 440, 800) })).toEqual([]);
    expect(wrongParts(phone, { ...goodPhone, dock: box(0, 0, 390, 844), panel: box(0, 0, 390, 844) })).toEqual([]);
    expect(wrongParts(desk, { ...good, form: box(261.4, 699, 1019, 101), panel: box(20, 40, 1240, 720) })).toEqual([]);
  });
  it('报出问题：偏右的面板、盖住聊天的输入栏、没显示的顶栏、伸出屏幕', () => {
    expect(wrongParts(desk, { ...good, panel: box(640, 40, 600, 720) })).toEqual([{ part: 'panel', what: '不在正中：左边空 640，右边空 40' }]);
    expect(wrongParts(desk, { ...good, panel: box(640, 40, 1240, 720) })[0].what).toContain('在屏幕外面');
    expect(wrongParts(desk, { ...good, chat: box(260, 48, 1020, 752), form: box(260, 698, 1020, 102) })).toEqual([{ part: 'form', what: '盖住聊天区 102 像素' }]);
    expect(wrongParts(desk, { ...good, nav: box(260, 60, 1020, 48) })).toEqual([{ part: 'nav', what: '上边应该在 0，现在在 60' }]);
    expect(wrongParts(desk, { ...good, nav: null })).toEqual([{ part: 'nav', what: '没有显示' }]);
    expect(wrongParts(desk, { ...good, form: box(0, 698, 1280, 102) })[0]).toEqual({ part: 'form', what: '左边应该在 260，现在在 0' });
    expect(wrongParts(phone, { ...goodPhone, dock: box(195, 0, 390, 844) })[0].part).toBe('dock');
  });
});

it('选择器里的名字不写出来', () => {
  expect(safeSelector('.mes[ch_name="霁蓝"]\n  .a')).toBe('.mes[ch_name=…] .a');
  expect(safeSelector(String.raw`.a[x="b\"霁蓝"] .c`)).toBe('.a[x=…] .c');
  expect(safeSelector('.a[x=霁蓝] .c')).toBe('.a[x=…] .c');
  expect(safeSelector(String.raw`.a\"[ch_name="霁蓝"]`)).not.toContain('霁蓝');
  expect(safeSelector('.a[x="霁蓝')).not.toContain('霁蓝');
  expect(safeSelector('.a[open] > .b:not(.c)')).toBe('.a[open] > .b:not(.c)');
});

it('样式的值里不带文字和网址', () => {
  expect(safeValue(' calc(100% - 20px) ')).toBe('calc(100% - 20px)');
  expect(safeValue('url(https://a.b/?k=1)')).toBe('…');
  expect(safeValue('"悄悄话"')).toBe('…');
  expect(safeValue('霁蓝', '--name')).toBe('…');
  expect(safeValue('-12px', '--x')).toBe('-12px');
  expect(safeValue('123-secret', '--x')).toBe('…');
});

it('iPhone 横屏：酒馆给刘海留的边距不算错', () => {
  const s: LayoutState = { w: 844, h: 390, phone: true, collapsed: false, home: false };
  const b: Boxes = { nav: box(0, 0, 844, 52), sheld: box(0, 52, 844, 338), chat: box(44, 52, 756, 260), form: box(44, 312, 756, 78) };
  expect(wrongParts({ ...s, padLeft: 44, padRight: 44 }, b)).toEqual([]);
  expect(wrongParts(s, b).length).toBe(2);
});
