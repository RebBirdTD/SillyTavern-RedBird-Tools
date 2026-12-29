import { describe, expect, it } from 'vitest';
import { namesIn } from './findNames';

const find = (names: string[], text: string) => namesIn(names)(text).sort();

describe('namesIn', () => {
  it('matches whole names only', () => {
    expect(find(['fuyu-ball'], 'a "fuyu-ball" b')).toEqual(['fuyu-ball']);
    expect(find(['fuyu-ball'], 'fuyu-ball-2 xfuyu-ball')).toEqual([]);
    expect(find(['fuyu-ball'], 'fuyu-ball')).toEqual(['fuyu-ball']);
  });
  it('finds a short name even when a longer one starts the same', () => {
    expect(find(['phone', 'phone-ball'], '.phone{} .phone-ball{}')).toEqual(['phone', 'phone-ball']);
    expect(find(['phone', 'phone-ball'], 'phone-ball-x phone')).toEqual(['phone']);
  });
  it('handles Chinese names and characters outside the basic plane', () => {
    expect(find(['悬浮球收纳'], '「悬浮球收纳」')).toEqual(['悬浮球收纳']);
    expect(find(['悬浮球收纳'], '我的悬浮球收纳')).toEqual([]);
    expect(find(['phone'], '𠀀phone')).toEqual([]);
    expect(find(['phone'], '😀phone😀')).toEqual(['phone']);
  });
  it('names with dots, colons, slashes or = have to match whole', () => {
    expect(find(['phone.sms', 'my:key', 'id=status'], "set('phone.sms'); set('my:key'); `/inject id=status`")).toEqual(['id=status', 'my:key', 'phone.sms']);
    expect(find(['phone.sms', 'id=status'], 'phoneXsms grid=status phone.smsx id=status.detail')).toEqual([]);
  });
  it('a rejected id does not hide the longer name behind it', () => {
    expect(find(['id=status', 'status.detail'], '/inject id=status.detail text')).toEqual(['status.detail']);
  });
  it('ignores names too short or with other characters', () => {
    expect(find(['ball', 'a.b*c(d', ''], 'ball a.b*c(d')).toEqual([]);
  });
});
