import { describe, expect, it } from 'vitest';
import { tokenExpired } from './pageExpired';

const reply = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe('tokenExpired', () => {
  it('令牌换了：过期', async () => { expect(await tokenExpired('a', reply({ token: 'b' }))).toBe(true); });
  it('令牌一样：没过期，403 是别的原因', async () => { expect(await tokenExpired('a', reply({ token: 'a' }))).toBe(false); });
  it('关掉了保护（disabled）：没过期', async () => { expect(await tokenExpired('disabled', reply({ token: 'disabled' }))).toBe(false); });
  it('问不到时不下结论', async () => {
    expect(await tokenExpired('a', reply({}, 500))).toBe(false);
    expect(await tokenExpired('a', reply({}))).toBe(false);
    expect(await tokenExpired('a', (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch)).toBe(false);
    expect(await tokenExpired(undefined, reply({ token: 'b' }))).toBe(false);
  });
});
