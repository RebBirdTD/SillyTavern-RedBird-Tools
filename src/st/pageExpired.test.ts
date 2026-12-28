import { describe, expect, it } from 'vitest';
import { pageRejected } from './pageExpired';

const reply = (status: number) => (async () => new Response(null, { status })) as unknown as typeof fetch;

describe('pageRejected', () => {
  it('检查请求也被拒绝：页面过期', async () => { expect(await pageRejected({}, reply(403))).toBe(true); });
  it('检查请求通过：刚才的 403 是别的原因', async () => { expect(await pageRejected({}, reply(204))).toBe(false); });
  it('没有这个检查、服务器出错、连不上：不下结论', async () => {
    expect(await pageRejected({}, reply(404))).toBe(false);
    expect(await pageRejected({}, reply(502))).toBe(false);
    expect(await pageRejected({}, (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch)).toBe(false);
  });
});
