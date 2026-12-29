import { expect, test } from 'vitest';
import { firstRange, growDown, growUp, parseQuery, pieceOf, plain, spots, trim } from './findChat';

test('数字是楼层号，没有这一楼时当文字找', () => {
  expect(parseQuery('100', 500)).toEqual({ floor: 100 });
  expect(parseQuery(' #0 ', 500)).toEqual({ floor: 0 });
  expect(parseQuery('１００', 500)).toEqual({ floor: 100 });
  expect(parseQuery('1999', 500)).toEqual({ word: '1999' });
  expect(parseQuery('100 米', 500)).toEqual({ word: '100 米' });
  expect(parseQuery('  ', 500)).toBeNull();
  expect(parseQuery('__init__', 500)).toEqual({ word: 'init' });
  expect(parseQuery('user_id', 500)).toEqual({ word: 'user_id' });
});

test('只找屏幕上看得到的字', () => {
  expect(plain('<div class="钥匙">门</div>\n\n**开**了<!-- 钥匙 --><style>.a{}</style>')).toBe('门 开了');
  expect(plain('3 < 5 > 2')).toBe('3 < 5 > 2');
  expect(plain('**门**开了，<b>雨</b>停了')).toBe('门开了，雨停了');
  expect(plain('_斜_ user_id __init__')).toBe('斜 user_id init');
  expect(pieceOf(plain('<b title="钥匙">门</b>'), '钥匙')).toBeNull();
  expect(pieceOf('The KEY', 'key')).toEqual({ before: 'The ', hit: 'KEY', after: '' });
  const p = pieceOf('一'.repeat(100) + '钥匙' + '二'.repeat(300), '钥匙')!;
  expect(p.before).toBe('…' + '一'.repeat(16));
  expect(p.after.length).toBe(120);
});

test('变小写后长度会变的字母，位置也对', () => {
  expect(pieceOf('去 İzmir 吧', 'İzmir')).toEqual({ before: '去 ', hit: 'İzmir', after: ' 吧' });
  expect(spots('AaAaA', 'aa', 9)).toEqual([0, 2]);
  expect(spots('啊'.repeat(1000), '啊', 5)).toEqual([0, 1, 2, 3, 4]);
});

test('只画正在看的附近几楼', () => {
  expect(firstRange(null, 500)).toEqual({ a: 492, b: 499 });
  expect(firstRange(null, 3)).toEqual({ a: 0, b: 2 });
  expect(firstRange(1, 500)).toEqual({ a: 0, b: 7 });
  expect(growUp({ a: 3, b: 9 })).toEqual({ a: 0, b: 9 });
  expect(growDown({ a: 0, b: 498 }, 500)).toEqual({ a: 0, b: 499 });
  expect(trim({ a: 0, b: 90 }, 45)).toEqual({ a: 15, b: 75 });
  const r = { a: 40, b: 60 };
  expect(trim(r, 50)).toBe(r);
});
