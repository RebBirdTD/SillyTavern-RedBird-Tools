import { describe, expect, it } from 'vitest';
import { emptySend } from './tapTwice';

const ai = { is_user: false }, me = { is_user: true };

describe('emptySend', () => {
  it('空着、最后一条是 AI 的：要再点一次', () => expect(emptySend({ text: '', file: false, last: ai })).toBe(true));
  it('写了字、带了附件：直接发', () => {
    expect(emptySend({ text: '你好', file: false, last: ai })).toBe(false);
    expect(emptySend({ text: '', file: true, last: ai })).toBe(false);
  });
  it('最后一条是自己的：直接让 AI 回', () => expect(emptySend({ text: '', file: false, last: me })).toBe(false));
  it('没有聊天：不拦', () => expect(emptySend({ text: '', file: false, last: undefined })).toBe(false));
});
