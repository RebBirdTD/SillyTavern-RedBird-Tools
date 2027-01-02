import { describe, expect, it } from 'vitest';
import { listOf, listRequest } from './apiProfile';
import { followed, type ModelChoice } from './cards';

describe('只绑定模型，API 跟随全局', () => {
  const g: ModelChoice = { source: 'custom', model: 'deepseek-v4', profile: 'b', provider: null };
  it('换成现在全局的 API，模型用绑定的', () => {
    const m = followed({ source: 'openrouter', model: 'claude-opus-5', follow: true }, g);
    expect(m).toEqual({ ...g, model: 'claude-opus-5', follow: true, base: g });
  });
  it('没写跟随的（以前绑定的、指定了 API 的）原样', () => {
    const old = { source: 'openrouter', model: 'x' };
    expect(followed(old, g)).toBe(old);
    expect(followed({ source: 'custom', model: 'x', profile: 'a' }, g).profile).toBe('a');
  });
  it('没连上、不知道全局是什么时，只剩来源和模型', () => {
    expect(followed({ source: 'custom', model: 'x', follow: true }, null)).toEqual({ source: 'custom', model: 'x', follow: true });
  });
});

describe('不换连接，读另一个 API 的模型', () => {
  it('地址和密钥来自同一个 API', () => {
    expect(listRequest({ source: 'custom', url: 'https://a.example/v1', key: 'k1' }, undefined, [])).toEqual({ chat_completion_source: 'custom', custom_url: 'https://a.example/v1', secret_id: 'k1' });
  });
  it('没记密钥的自定义地址：不让酒馆拿当前启用的密钥去用', () => {
    expect(listRequest({ source: 'custom', url: 'https://a.example/v1' }, undefined, [])?.secret_id).toBe('none');
  });
  it('1.20 的连接快照：验证方式、请求头用快照里的', () => {
    const snap = { version: 1, auth: { mode: 'bearer' }, credential: { mode: 'reference', id: 'k2' }, settings: { custom_include_headers: 'X: 1' } };
    expect(listRequest({ source: 'custom', url: 'https://a.example/v1', key: 'k2' }, snap, [])).toMatchObject({ custom_auth: { version: 1, auth: snap.auth, credential: snap.credential }, custom_include_headers: 'X: 1', secret_id: 'k2' });
    expect(listRequest({ source: 'custom', url: 'https://a.example/v1' }, { models: { mode: 'manual' } }, [])).toBeNull();
  });
  it('换过地址的官方来源：地址和密码来自同一个代理', () => {
    const px = [{ name: 'None', url: '', password: '' }, { name: 'p', url: 'https://p.example/v1', password: 'pw' }];
    expect(listRequest({ source: 'openai', proxy: 'p', key: 'official' }, undefined, px)).toMatchObject({ reverse_proxy: 'https://p.example/v1', proxy_password: 'pw', secret_id: 'none' });
    expect(listRequest({ source: 'openai', proxy: 'gone' }, undefined, px)).toBeNull();
    expect(listRequest({ source: 'openai', key: 'official' }, undefined, px)).toEqual({ chat_completion_source: 'openai', secret_id: 'official' });
  });
  it('酒馆不读列表的来源、别的 API 类型不发', () => {
    for (const source of ['claude', 'vertexai', '', 'custom:abc']) expect(listRequest({ source }, undefined, [])).toBeNull();
    expect(listRequest({ source: 'custom', url: '不是地址' }, undefined, [])).toBeNull();
  });
  it('整理返回的列表', () => {
    expect(listOf({ data: [{ id: 'b' }, { id: 'a', name: 'A' }, { id: 'b' }, {}] })).toEqual([{ id: 'a', label: 'A' }, { id: 'b', label: 'b' }]);
    expect(listOf({ models: [{ name: 'c' }] })).toEqual([{ id: 'c', label: 'c' }]);
    expect(listOf({ error: true, data: { data: [] } })).toBeNull();
    expect(listOf({ error: true, data: [] })).toBeNull();
  });
});
