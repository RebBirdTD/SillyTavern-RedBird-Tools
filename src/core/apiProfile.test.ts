import { describe, expect, it } from 'vitest';
import { freeName, hostOf, isLocal, keyAt, keyGone, keyless, listRequest, OFFICIAL_URL, orderApis, ENDPOINTS, proxyFor, sameConn, sameHost, savedConn, SITE_URLS, validUrl, whereSaved, type SavedConn, type Where } from './apiProfile';

const map = { custom: { selected: 'openai', source: 'custom' }, google: { selected: 'openai', source: 'makersuite' }, koboldcpp: { selected: 'textgenerationwebui', type: 'koboldcpp' } };
const now = { source: 'custom', url: 'https://a.example/v1', model: 'm1', key: 'k1', proxy: 'None' };

const proxies = [{ name: 'None', url: '', password: '' }, { name: 'r', url: 'https://r.example/v1', password: 'p1' }, { name: 'r (2)', url: 'https://r.example/v1', password: 'p2' }];
const same = (s: SavedConn, live: Where) => sameConn(whereSaved(s, proxies), live);

describe('连接配置', () => {
  it('读出来源、地址、模型和密钥；新版把自定义连接整个存在一起', () => {
    expect(savedConn({ mode: 'cc', api: 'google', model: 'x' }, map)).toMatchObject({ source: 'makersuite', model: 'x', url: undefined });
    expect(savedConn({ mode: 'tc', api: 'koboldcpp', 'api-url': 'http://127.0.0.1:5001' }, map)).toMatchObject({ source: '', url: 'http://127.0.0.1:5001' });
    expect(savedConn({ mode: 'cc', api: 'custom', 'custom-connection': { settings: { custom_url: 'https://a.example/v1', custom_model: 'm1' }, credential: { id: 'k1' } } }, map))
      .toMatchObject({ source: 'custom', url: 'https://a.example/v1', model: 'm1', key: 'k1' });
    expect(savedConn({ mode: 'cc', api: 'custom', 'custom-connection': { version: 1, excluded: true } }, map)).toMatchObject({ source: 'custom', url: undefined, key: undefined });
    expect(savedConn({ mode: 'cc', api: 'custom', 'api-url': 'https://old.example/v1', 'secret-id': 'k', 'custom-connection': { version: 1, excluded: true } }, map)).toMatchObject({ url: undefined, key: undefined });
    expect(listRequest({ source: 'siliconflow', url: SITE_URLS.siliconflow.cn }, undefined, [])).toBeNull();
  });
  it('只比配置里存了的；来源不同就不用再比别的', () => {
    const s = savedConn({ mode: 'cc', api: 'custom', model: 'm1', 'api-url': 'https://a.example/v1/', 'secret-id': 'k1' }, map);
    expect(same(s, now)).toBe(true);
    expect(same(s, { ...now, url: 'https://b.example/v1' })).toBe(false);
    expect(same(s, { ...now, key: 'k2' })).toBe(false);
    expect(same(s, { ...now, source: 'claude' })).toBe(false);
    expect(same({ source: 'custom' }, now)).toBe(true);
  });
  it('官方来源换了地址也算不一样；用代理时不比密钥', () => {
    const live = { ...now, source: 'claude', url: OFFICIAL_URL.claude };
    const s = { source: 'claude', proxy: 'None', key: 'k1' };
    expect(same(s, live)).toBe(true);
    expect(same(s, { ...live, url: 'https://r.example/v1', proxy: 'r' })).toBe(false);
    expect(same(s, { ...live, key: 'k9' })).toBe(false);
    expect(same({ ...s, proxy: 'r' }, { ...live, url: 'https://r.example/v1', proxy: 'r', key: 'k9' })).toBe(true);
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
  it('硅基流动这类有两个站的：存的是短名字，要换成地址来比，读模型列表也要去对的站', () => {
    const m = { ...map, siliconflow: { selected: 'openai', source: 'siliconflow' } };
    const cn = savedConn({ mode: 'cc', api: 'siliconflow', 'api-url': 'cn', 'secret-id': 'k1' }, m);
    expect(cn.url).toBe('https://api.siliconflow.cn/v1');
    expect(same(cn, { ...now, source: 'siliconflow', url: 'https://api.siliconflow.com/v1' })).toBe(false);
    expect(listRequest(cn, undefined, [])).toMatchObject({ siliconflow_endpoint: 'cn', secret_id: 'k1' });
    expect(listRequest({ source: 'siliconflow', key: 'k1' }, undefined, [])).toBeNull();
  });
  it('走代理的不看存着的密钥，删掉了也能用', () => {
    expect(keyGone({ source: 'claude', key: 'k1', proxy: 'r' }, { api_key_claude: [{ id: 'k2' }] })).toBe(false);
  });
  it('代理预设：一样的直接用，重名的另起名字', () => {
    const have = [{ name: 'None', url: '', password: '' }, { name: 'r.example', url: 'https://r.example/v1', password: 'p1' }];
    expect(proxyFor('https://r.example/v1/', 'p1', have)).toEqual({ name: 'r.example', exists: true });
    expect(proxyFor('https://r.example/v1', 'p2', have)).toEqual({ name: 'r.example (2)', exists: false });
  });
});

describe('是不是同一个 API、列表顺序、不重名', () => {
  it('来源、地址、密钥都一样才算；有一边没记的不比', () => {
    const a = { source: 'custom', url: 'https://a.example/v1', key: 'k1' };
    expect(sameConn(a, { ...a, url: 'https://a.example/v1/' })).toBe(true);
    expect(sameConn(a, { ...a, key: 'k2' })).toBe(false);
    expect(sameConn(a, { ...a, url: 'https://b.example/v1' })).toBe(false);
    expect(sameConn(a, { source: 'openai', url: a.url, key: 'k1' })).toBe(false);
    expect(sameConn(a, { source: 'custom' })).toBe(true);
  });
  it('当前的在最前，然后全局的，其余照原来的顺序；没有的编号不影响', () => {
    const l = ['a', 'b', 'c', 'd'].map((id) => ({ id }));
    const ids = (now: string, g: string) => orderApis(l, now, g).map((x) => x.id).join('');
    expect(ids('c', 'b')).toBe('cbad');
    expect(ids('c', 'c')).toBe('cabd');
    expect(ids('', 'x')).toBe('abcd');
  });
  it('重名加 (2)、(3)', () => {
    expect(freeName('甲', [])).toBe('甲');
    expect(freeName('甲', ['甲', '甲 (2)'])).toBe('甲 (3)');
  });
});

describe('用不上代理的来源', () => {
  // 酒馆存配置时，不管什么来源都记下当时选着的代理
  const map = Object.fromEntries(['custom', 'openrouter', 'claude'].map((x) => [x, { selected: 'openai', source: x }]));
  it('不看配置里记着的代理', () => {
    expect(savedConn({ mode: 'cc', api: 'openrouter', proxy: 'relay', 'secret-id': 'k1' }, map)).toMatchObject({ key: 'k1', proxy: undefined });
    expect(savedConn({ mode: 'cc', api: 'custom', 'api-url': 'https://a.example/v1', proxy: 'relay', 'secret-id': 'k1' }, map)).toMatchObject({ url: 'https://a.example/v1', key: 'k1', proxy: undefined });
    expect(savedConn({ mode: 'cc', api: 'claude', proxy: 'relay' }, map).proxy).toBe('relay');
  });
});

describe('Z.AI、Vertex AI 也能走代理', () => {
  const live = { source: 'zai', url: 'https://api.z.ai/api/paas/v4', model: 'm', key: 'k1', proxy: 'None' };
  const site = { source: 'zai', url: 'https://api.z.ai/api/paas/v4', key: 'k1' };
  const relayed = { ...live, url: 'https://r.example/v1', proxy: 'r' };
  it('走代理和直连的不是同一个', () => {
    expect(same({ ...site, proxy: 'r' }, live)).toBe(false);
    expect(same({ ...site, proxy: 'None' }, relayed)).toBe(false);
    expect(same(site, relayed)).toBe(false);
    expect(same({ ...site, proxy: 'r' }, relayed)).toBe(true);
    expect(same({ ...site, proxy: 'None' }, live)).toBe(true);
  });
  it('Vertex AI 存的是地区，换成那个地区的地址；别的 Google 地址不算', () => {
    const v = (r: string) => savedConn({ mode: 'cc', api: 'vertexai', 'api-url': r }, { vertexai: { selected: 'openai', source: 'vertexai' } });
    expect(v('us-central1').url).toBe('https://us-central1-aiplatform.googleapis.com');
    expect(v('global').url).toBe('https://aiplatform.googleapis.com');
    expect([ENDPOINTS.vertexai.name(v('us-central1').url!), ENDPOINTS.vertexai.name(v('global').url!), ENDPOINTS.vertexai.name('https://aiplatform.googleapis.com/v1/x'), ENDPOINTS.vertexai.name('https://a.example')]).toEqual(['us-central1', 'global', undefined, undefined]);
    expect(same(v('global'), { source: 'vertexai', url: v('us-central1').url!, proxy: 'None' })).toBe(false);
  });
});

describe('同一个中转、两个代理预设', () => {
  const a = { source: 'claude', url: 'https://r.example/v1', proxy: 'r' };
  it('不是同一个 API；没记预设的不比；用不上代理的来源不看它', () => {
    expect(sameConn(a, { ...a, proxy: 'r (2)' })).toBe(false);
    expect(sameConn(a, { ...a, proxy: undefined })).toBe(true);
    expect(sameConn({ ...a, url: undefined, proxy: '删掉的' }, a)).toBe(false);
    expect(sameConn({ source: 'custom', url: 'u', proxy: 'x' }, { source: 'custom', url: 'u', proxy: 'y' })).toBe(true);
  });
});

describe('酒馆存的那一项，按来源理解', () => {
  const saved = (source: string, at: string) => savedConn({ mode: 'cc', api: source, 'api-url': at }, { [source]: { selected: 'openai', source } }).url;
  it('端点的名字换成地址，再换回来还是它', () => {
    for (const [source, names] of Object.entries({ siliconflow: ['cn', 'global'], minimax: ['cn', 'global'], zai: ['common', 'coding'], pollinations: ['anonymous', 'authenticated'], vertexai: ['global', 'us-central1'] })) {
      for (const n of names) { expect(saved(source, n)).toMatch(/^https:/); expect(ENDPOINTS[source].name(saved(source, n)!)).toBe(n); }
      expect(ENDPOINTS[source].url(ENDPOINTS[source].fallback)).toBeTruthy();
    }
  });
  it('读模型列表时带上端点的名字；没记密钥的只有匿名的能读', () => {
    const at = (n: string) => ({ source: 'pollinations', url: ENDPOINTS.pollinations.url(n) });
    expect(listRequest(at('anonymous'), undefined, [])).toMatchObject({ pollinations_endpoint: 'anonymous' });
    expect(listRequest({ ...at('authenticated'), key: 'k' }, undefined, [])).toMatchObject({ pollinations_endpoint: 'authenticated', secret_id: 'k' });
    expect(listRequest(at('authenticated'), undefined, [])).toBeNull();
    expect(listRequest({ source: 'pollinations', key: 'k' }, undefined, [])).toBeNull();
  });
  it('固定地址的来源，不理会「自定义」留下的旧地址', () => {
    expect(saved('openai', 'https://old.example/v1')).toBeUndefined();
    expect(saved('custom', 'https://old.example/v1')).toBe('https://old.example/v1');
  });
  it('存了密钥的，和现在没有密钥的不一样', () => {
    expect(sameConn({ source: 'custom', url: 'u', key: 'k' }, { source: 'custom', url: 'u', key: '' })).toBe(false);
  });
});

describe('任意两个 API 都分得清', () => {
  const vx = (r: string) => savedConn({ mode: 'cc', api: 'vertexai', 'api-url': r, proxy: 'None', 'secret-id': 'v' }, { vertexai: { selected: 'openai', source: 'vertexai' } });
  const apis: SavedConn[] = [
    { source: 'claude', proxy: 'None', key: 'k1' }, { source: 'claude', proxy: 'None', key: 'k2' }, { source: 'claude', proxy: 'r', key: 'k1' }, { source: 'claude', proxy: 'r (2)', key: 'k1' }, { source: 'claude', proxy: '删掉的', key: 'k1' },
    { source: 'openai', proxy: 'None', key: 'o' }, { source: 'openai', proxy: 'r', key: 'o' },
    { source: 'zai', url: 'https://api.z.ai/api/paas/v4', proxy: 'None', key: 'z' }, { source: 'zai', url: 'https://api.z.ai/api/coding/paas/v4', proxy: 'None', key: 'z' }, { source: 'zai', url: 'https://api.z.ai/api/paas/v4', proxy: 'r', key: 'z' }, { source: 'zai', url: 'https://api.z.ai/api/paas/v4', proxy: '删掉的', key: 'z' },
    { source: 'pollinations', url: ENDPOINTS.pollinations.url('anonymous') }, { source: 'pollinations', url: ENDPOINTS.pollinations.url('authenticated') },
    vx('global'), vx('us-central1'), { ...vx('us-central1'), proxy: 'r' },
    { source: 'custom', url: 'https://r.example/v1', key: 'c1' }, { source: 'custom', url: 'https://r.example/v1', key: 'c2' }, { source: 'custom', url: 'https://s.example/v1', key: 'c1' },
  ];
  it('自己和自己一样，和别的都不一样', () => {
    const at = apis.map((c) => whereSaved(c, proxies));
    at.forEach((a, i) => at.forEach((b, j) => expect([i, j, sameConn(a, b)]).toEqual([i, j, i === j])));
  });
});

describe('地址和密钥成对', () => {
  const a = { source: 'custom', url: 'https://a.example/v1', key: 'ka' }, b = { source: 'custom', url: 'https://b.example/v1/', key: 'kb' };
  const o = { source: 'openai', url: OFFICIAL_URL.openai, key: 'ko' };
  it('只给这个地址自己的那把', () => {
    expect(keyAt('custom', 'https://a.example/v1', [b, a])).toBe('ka');
    expect(keyAt('custom', 'https://b.example/other', [a, b])).toBe('kb');
    expect(keyAt('openai', 'https://api.openai.com/v1/', [a, o])).toBe('ko');
  });
  it('别的地址、别的来源、同一家的另一个站，都不能顶上', () => {
    expect(keyAt('custom', 'https://c.example/v1', [a, b, o])).toBe('');
    expect(keyAt('openai', a.url, [a, o])).toBe('');
    expect(keyAt('siliconflow', SITE_URLS.siliconflow.cn, [{ source: 'siliconflow', url: SITE_URLS.siliconflow.global, key: 'kg' }])).toBe('');
    expect(keyAt('custom', 'http://a.example/v1', [a])).toBe('');
  });
  it('没有固定地址的来源，地址都是空的也算同一处', () => expect(keyAt('x', '', [{ source: 'x', url: '', key: 'kx' }])).toBe('kx'));
});

it('不用密钥的只有 Pollinations 的匿名端点', () => {
  const at = (n: string) => ENDPOINTS.pollinations.url(n)!;
  expect([keyless('pollinations', at('anonymous')), keyless('pollinations', at('authenticated')), keyless('custom', at('anonymous')), keyless('openai', OFFICIAL_URL.openai)]).toEqual([true, false, false, false]);
});
