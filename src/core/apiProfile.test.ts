import { describe, expect, it } from 'vitest';
import { connDiff, hostOf, isLocal, keyGone, proxyFor, sameHost, savedConn, validUrl } from './apiProfile';

const map = { custom: { selected: 'openai', source: 'custom' }, google: { selected: 'openai', source: 'makersuite' }, koboldcpp: { selected: 'textgenerationwebui', type: 'koboldcpp' } };
const now = { source: 'custom', url: 'https://a.example/v1', model: 'm1', key: 'k1', proxy: 'None' };

describe('连接配置', () => {
  it('读出来源、地址、模型和密钥；新版把自定义连接整个存在一起', () => {
    expect(savedConn({ mode: 'cc', api: 'google', model: 'x' }, map)).toMatchObject({ source: 'makersuite', model: 'x', url: undefined });
    expect(savedConn({ mode: 'tc', api: 'koboldcpp', 'api-url': 'http://127.0.0.1:5001' }, map)).toMatchObject({ source: '', url: 'http://127.0.0.1:5001' });
    expect(savedConn({ mode: 'cc', api: 'custom', 'custom-connection': { settings: { custom_url: 'https://a.example/v1', custom_model: 'm1' }, credential: { id: 'k1' } } }, map))
      .toMatchObject({ source: 'custom', url: 'https://a.example/v1', model: 'm1', key: 'k1' });
    expect(savedConn({ mode: 'cc', api: 'custom', 'custom-connection': { version: 1, excluded: true } }, map)).toMatchObject({ source: 'custom', url: undefined, key: undefined });
  });
  it('只比配置里存了的；来源不同就不用再比别的', () => {
    const s = savedConn({ mode: 'cc', api: 'custom', model: 'm1', 'api-url': 'https://a.example/v1/', 'secret-id': 'k1' }, map);
    expect(connDiff(s, now)).toEqual([]);
    expect(connDiff(s, { ...now, model: 'm2' })).toEqual(['model']);
    expect(connDiff(s, { ...now, url: 'https://b.example/v1', key: 'k2' })).toEqual(['url', 'key']);
    expect(connDiff(s, { ...now, source: 'claude', model: 'z' })).toEqual(['source']);
    expect(connDiff({ source: 'custom' }, now)).toEqual([]);
    expect(connDiff({ source: '' , model: 'q' }, now)).toEqual([]);
  });
  it('官方来源换了地址也算不一样；用代理时不比密钥', () => {
    const s = { source: 'claude', proxy: 'None', key: 'k1' };
    expect(connDiff(s, { ...now, source: 'claude', proxy: 'relay' })).toEqual(['url']);
    expect(connDiff(s, { ...now, source: 'claude', key: 'k9' })).toEqual(['key']);
  });
  it('密钥删掉了才提醒；密钥列表没读到时不乱说', () => {
    expect(keyGone({ source: 'custom', key: 'k1' }, { api_key_custom: [{ id: 'k2' }] })).toBe(true);
    expect(keyGone({ source: 'custom', key: 'k1' }, { api_key_custom: [{ id: 'k1' }] })).toBe(false);
    expect(keyGone({ source: 'custom', key: 'k1' }, {})).toBe(false);
    expect(keyGone({ source: 'custom' }, { api_key_custom: [] })).toBe(false);
  });
  it('地址', () => {
    expect(hostOf('http://192.168.1.20:5001/v1')).toBe('192.168.1.20:5001');
    expect(hostOf('乱写的')).toBe('乱写的');
    expect(sameHost('https://a.example/v1', 'https://a.example/')).toBe(true);
    expect(sameHost('', '')).toBe(false);
    expect([validUrl('https://a.b'), validUrl('a.b/v1'), validUrl('javascript:1')]).toEqual([true, false, false]);
    expect([isLocal('http://127.0.0.1:1'), isLocal('http://172.20.0.2'), isLocal('http://172.40.0.2'), isLocal('https://10.example.com')]).toEqual([true, true, false, false]);
  });
  it('代理预设：一样的直接用，重名的另起名字', () => {
    const have = [{ name: 'None', url: '', password: '' }, { name: 'r.example', url: 'https://r.example/v1', password: 'p1' }];
    expect(proxyFor('https://r.example/v1/', 'p1', have)).toEqual({ name: 'r.example', exists: true });
    expect(proxyFor('https://r.example/v1', 'p2', have)).toEqual({ name: 'r.example (2)', exists: false });
  });
});
