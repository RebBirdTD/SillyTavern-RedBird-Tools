import { describe, expect, it } from 'vitest';
import { hiddenInFolders, tagFolders } from './tagFolders';

const card = (name: string, lastChat: number, ...tags: string[]) => ({ name, lastChat, tags: tags.map((id) => ({ id })) });
const tags = [
  { id: 'a', name: '古风', folder_type: 'OPEN', create_date: 1 },
  { id: 'b', name: '校园', folder_type: 'CLOSED', create_date: 2 },
  { id: 'c', name: '男主', folder_type: 'NONE' },
  { id: 'd', name: '老标签' },
  { id: 'e', name: '刚建的', folder_type: 'OPEN', create_date: 900 },
];
const cards = [card('x', 100, 'a', 'b', 'c'), card('y', 500, 'b', 'd'), card('z', 50, 'c')];

describe('tagFolders', () => {
  it('只有设成文件夹的标签算；一张卡可以在多个里；空的也在；最近的排前面', () => {
    expect(tagFolders(tags, cards).map((f) => [f.name, f.items.map((i) => i.name)])).toEqual([['刚建的', []], ['校园', ['x', 'y']], ['古风', ['x']]]);
  });
  it('只藏「只在文件夹里显示」的那些，同时也在别的文件夹里的一样藏', () => {
    expect([...hiddenInFolders(tagFolders(tags, cards))].map((i) => i.name)).toEqual(['x', 'y']);
  });
});
