import { expect, it } from 'vitest';
import { inFolders } from './folders';

const show = (l: string, first = '') => inFolders([...l], (x) => (/[A-Z]/.test(x) ? (x < 'M' ? '甲' : '乙') : ''), (x) => first.includes(x)).map((b) => `${b.folder ?? ''}:${b.items.join('')}`).join(' ');

it('lists folders, used ones first', () => {
  expect(show('')).toBe('');
  expect(show('abc')).toBe(':abc');
  expect(show('aZbAB')).toBe('甲:AB 乙:Z :ab');
  expect(show('aBZbAc', 'aBb')).toBe(':a 甲:BA :b 乙:Z :c');
});
