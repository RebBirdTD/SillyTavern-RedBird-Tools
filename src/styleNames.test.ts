/// <reference types="vite/client" />
/** 角色卡、扩展自带的样式管着整个页面：给自己的 .card、.phone 写的，也会套到同名的地方。这些常见的容器名一律加 rbt- */
import { expect, it } from 'vitest';

const PLAIN = /\.(card|phone|container|wrapper|panel|modal|dialog|header|footer|content|title|body|button|btn|item|menu|sidebar|overlay|fold|note|two)(?![\w-])/;
const css = import.meta.glob('./**/*.css', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

it('样式里不用别人也常用的类名', () => {
  expect(Object.keys(css).length).toBeGreaterThan(5);
  const hit = Object.entries(css).flatMap(([f, s]) => s.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' ')).split('\n')
    .flatMap((l, i) => (PLAIN.test(l.split('{')[0]) ? [`${f}:${i + 1} ${l.trim().slice(0, 90)}`] : [])));
  expect(hit).toEqual([]);
});
