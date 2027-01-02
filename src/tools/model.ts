/**
 * 模型：读、换酒馆现在的 API + 模型，读写预设文件里的模型（预设专用模型）。
 *
 * 换卡时的顺序（见 tools/env/setup.ts 的 modelFor）：角色卡专用模型 > 预设专用模型 > 全局模型。
 * 预设专用模型就是预设文件里存的 API 和模型：酒馆保存预设时顺手存进去，「将预设与 API 配置绑定」（默认开着）时换预设就换上。
 * 作者导出的预设大多不带；带了的（比如 Default 带着 OpenAI）一换过去 API 就跟着变了。
 */
import { t } from '../i18n/i18n';
import { hostOf } from '../core/apiProfile';
import { followed, type ModelChoice } from '../core/cards';
import { ctx, loaded, runSlash, settings, slashQuote, toast, type Any } from '../st/st';
import { track } from '../st/busy';
import { regexJob } from '../st/regexStore';

export type { ModelChoice };

export const SOURCE_LABEL: Record<string, string> = {
  openrouter: 'OpenRouter', openai: 'OpenAI', claude: 'Claude', makersuite: 'Google AI Studio', vertexai: 'Vertex AI',
  deepseek: 'DeepSeek', custom: t('自定义（OpenAI 兼容）'), mistralai: 'Mistral', xai: 'xAI', groq: 'Groq', cohere: 'Cohere',
  perplexity: 'Perplexity', ai21: 'AI21', electronhub: 'Electron Hub', chutes: 'Chutes', nanogpt: 'NanoGPT', aimlapi: 'AI/ML API',
  pollinations: 'Pollinations', moonshot: 'Moonshot', fireworks: 'Fireworks', cometapi: 'CometAPI', azure_openai: 'Azure OpenAI',
  zai: 'Z.AI', siliconflow: 'SiliconFlow', workers_ai: 'Workers AI', minimax: 'MiniMax',
};

/**
 * 「哪个 API」由 api/bridge.ts 管（它认识酒馆的连接配置），装好以后登记在这里。没登记时和以前一样，只看来源和模型。
 * now：现在用的是哪个；same：两条记录是不是同一个 API（说不准的算同一个）；go：换过去，已经在用的不动。
 */
export interface ApiLink {
  now: () => Pick<ModelChoice, 'profile' | 'at'>;
  same: (a: ModelChoice, b: ModelChoice) => boolean;
  go: (m: ModelChoice) => Promise<boolean>;
  name: (id: string) => string;
  /** 这个来源现在的附加参数，没有就是空的 */
  extra?: (source: string) => Record<string, string> | undefined;
}
/** 角色卡那边的规矩（tools/env/setup.ts 登记）：现在的卡是不是用着自己的模型、全局是哪个、一次只做一件的那条队 */
export interface ModelRules { cardOwn: () => boolean; global: () => ModelChoice | null; turn: <T>(job: () => Promise<T>) => Promise<T>; /** 打开「API 设置」 */ open?: () => void }
let rules: ModelRules = { cardOwn: () => false, global: () => null, turn: (job) => job() };
export function setModelRules(r: ModelRules): void { rules = r; }
/** 要记下来、以后换回的：没保存过的连附加参数一起记。只记在设置里，不写进角色卡和预设 */
export function remembered(m: ModelChoice | null): ModelChoice | null {
  const x = m?.at ? link?.extra?.(m.source) : undefined;
  return x ? { ...m!, at: { ...m!.at!, x } } : m;
}
let link: ApiLink | null = null;
export function setApiLink(l: ApiLink): void { link = l; }

function oai(): Any | null {
  // 读酒馆模块失败时（比如酒馆不是装在网站根目录），退回酒馆公开给插件的同一份设置
  try { return loaded.openai?.oai_settings ?? ctx().chatCompletionSettings ?? null; } catch { return null; }
}

/** 设置里存模型的字段名：大多数是「来源_model」，Google AI Studio 例外。 */
const MODEL_FIELD: Record<string, string> = { makersuite: 'google_model' };

/**
 * 现在选的模型名。依次试：酒馆的读取函数 → 设置里对应的字段 → API 面板上显示的值。
 * 有用户反馈 API 连着却显示「没选模型」：只靠一种读法时，读不到就是空的。
 */
export function modelName(s: Any): string {
  const tries: (() => unknown)[] = [
    () => loaded.openai?.getChatCompletionModel?.(s),
    () => ctx().getChatCompletionModel?.(),
    () => s?.[MODEL_FIELD[String(s?.chat_completion_source)] ?? `${s?.chat_completion_source}_model`],
    () => {
      const src = String(s?.chat_completion_source ?? '');
      const el = document.querySelector<HTMLInputElement | HTMLSelectElement>(src === 'custom' ? '#custom_model_id' : `#model_${src}_select`);
      return el?.value;
    },
  ];
  for (const t of tries) {
    try { const v = t(); if (typeof v === 'string' && v.trim()) return v.trim(); } catch { /* 下一种 */ }
  }
  return '';
}

/** API 现在连着吗（酒馆的 online_status）。 */
export function apiConnected(): boolean {
  const st = String(ctx().onlineStatus ?? '');
  return !!st && st !== 'no_connection';
}

/** 酒馆没有真的验证过连接时写的几句状态（绕过了状态检查、端点地址不对、密钥只是存下了） */
const UNCHECKED = ['Not checked; use Test Message', 'Status check bypassed', 'Invalid endpoint URL. Requests may fail.', 'Invalid Azure endpoint URL. Requests may fail.', 'Key saved; press "Test Message" to verify.'];
/** 连接状态。unchecked：酒馆只说能用、没有验证过，界面照它的原话（status）写，不说「已连接」 */
export function connState(): { on: boolean; unchecked: boolean; status: string } {
  const on = apiConnected();
  const status = String(ctx().onlineStatus ?? '');
  const said = (s: string) => { try { return String(ctx().translate?.(s) ?? s); } catch { return s; } };
  return { on, unchecked: on && UNCHECKED.some((s) => s === status || said(s) === status), status };
}

/** Chat Completion is the only API where this applies. */
export function modelsApply(): boolean {
  return ctx().mainApi === 'openai' && !!oai();
}

export function currentModel(): ModelChoice | null {
  const s = oai();
  if (!s) return null;
  const model = modelName(s);
  return model ? { source: String(s.chat_completion_source), model, ...providerNow(String(s.chat_completion_source)), ...link?.now() } : null;
}

/** 「自定义」现在用的是哪个服务商（酒馆 1.20 起）；旧版酒馆、别的来源不写这一项 */
function providerNow(source: string): { provider?: string | null } {
  const api = ctx().customProviders;
  if (source !== 'custom' || typeof api?.active !== 'function') return {};
  return { provider: api.active() ?? null };
}

/** 玩家在列表里选、自己填的模型。「自定义」的列表来自现在这个服务商，一起记下来 */
export function pickedModel(source: string, model: string): ModelChoice {
  if (oai()?.chat_completion_source !== source) return { source, model };
  const id = link?.now().profile;
  return { source, model, ...providerNow(source), ...(id ? { profile: id } : {}) };
}

/** 换「自定义」的服务商。选好以后再触发一次来源下拉框，酒馆会按它的设置重新连接 */
async function useProvider(id: string | null): Promise<boolean> {
  const api = ctx().customProviders;
  if (typeof api?.select !== 'function') return id === null;
  if ((api.active() ?? null) === id) return true;
  try { await api.select(id); } catch (e) { console.warn('[RedBird] could not select the provider', id, e); return false; }
  window.jQuery?.('#chat_completion_source').trigger('change');
  return (api.active() ?? null) === id;
}

export function sameModel(a: ModelChoice | null | undefined, b: ModelChoice | null | undefined): boolean {
  // 存 API 时没选模型的（model 是空的）：只看是不是同一个 API
  return !!a && !!b && a.source === b.source && (a.model === b.model || (!!a.profile && !a.model) || (!!b.profile && !b.model))
    && (a.provider === undefined || b.provider === undefined || a.provider === b.provider)
    && (!link || link.same(a, b));
}

/** 记着的 API 的名字；没记、已经删掉的是空的 */
export const apiLabel = (m: ModelChoice): string => (m.profile ? link?.name(m.profile) ?? '' : '');
/** 这个 API 读得到模型列表，而列表里没有这个模型。没连上、读不到列表的不算 */
export function notListed(m: ModelChoice): boolean {
  const list = apiConnected() ? stModelList(m.source) : [];
  const want = m.model.trim().toLowerCase();
  return list.length > 0 && !list.some((o) => o.id.trim().toLowerCase() === want);
}
/** 模型下面的小字：API 的名字，没有就写来源 */
export const modelSub = (m: ModelChoice): string => apiLabel(m) || (m.source === 'custom' && m.at?.url ? hostOf(m.at.url) : '') || (SOURCE_LABEL[m.source] ?? m.source);

export function modelLabel(m: ModelChoice): string {
  const named = m.provider ? ctx().customProviders?.get?.(m.provider)?.label : '';
  return `${apiLabel(m) || named || (SOURCE_LABEL[m.source] ?? m.source)} · ${m.model}`;
}

/**
 * 酒馆 API 面板里这个来源的模型列表（酒馆连上以后从服务商那里读来的，和面板上的下拉框是同一份）。
 * 没连过、或者这个来源酒馆不给列表（比如自定义），就是空的。
 */
export function stModelList(source: string): { id: string; label: string }[] {
  const sel = document.querySelector<HTMLSelectElement>(`#model_${source === 'makersuite' ? 'google' : source}_select`);
  if (!sel) return [];
  const seen = new Set<string>();
  return [...sel.options].filter((o) => o.value && !seen.has(o.value) && (seen.add(o.value), true)).map((o) => ({ id: o.value, label: o.textContent?.trim() || o.value }));
}

/** The API + model saved inside a preset file (applied when switching to it if bound). */
export function presetConnection(name: string): ModelChoice | null {
  try {
    const p = ctx().getPresetManager('openai')?.getCompletionPresetByName?.(name);
    if (!p?.chat_completion_source) return null;
    const model = loaded.openai?.getChatCompletionModel?.(p);
    const source = String(p.chat_completion_source);
    const api = settings().presetInfo?.[name]?.api;
    const own = api?.follow && api.model === model ? { follow: true as const } : api && api.source === source && api.model === model && link?.name(api.profile) ? { profile: api.profile } : {};
    return model ? { source, model: String(model), ...own } : { source: String(p.chat_completion_source), model: '' };
  } catch {
    return null;
  }
}

/**
 * 把模型写进预设文件（null = 不指定：删掉预设里的 API 和这个 API 的模型，酒馆换预设时就不换模型）。
 * 只改这两项，预设里的其他设置不动。用 skipUpdate 存：酒馆默认存完会选中这个预设（等于换预设），这里不能换；
 * 所以内存里的预设列表自己更新。返回存没存成。
 */
/** 预设里和「连哪里」有关的几项（酒馆的 settingsToUpdate 里标着是连接的，不含各来源的模型） */
const CONN_FIELDS = ['chat_completion_source', 'custom_url', 'custom_include_headers', 'reverse_proxy', 'proxy_password', 'siliconflow_endpoint', 'minimax_endpoint', 'zai_endpoint', 'custom_include_body', 'custom_exclude_body',
  'azure_base_url', 'azure_deployment_name', 'azure_api_version', 'workers_ai_account_id', 'vertexai_auth_mode', 'vertexai_region', 'vertexai_express_project_id', 'pollinations_endpoint'];
export const writePresetModel = (name: string, m: ModelChoice | null): Promise<boolean> => regexJob(async () => { // 和改预设里的正则排一条队，不然会互相盖掉
  try {
    const pm = ctx().getPresetManager?.('openai');
    const list = pm?.getPresetList?.();
    const idx = list?.preset_names?.[name];
    if (!pm || idx === undefined || !list.presets[idx]) return false;
    const p = structuredClone(list.presets[idx]);
    const field = (src: string) => MODEL_FIELD[src] ?? `${src}_model`;
    if (m) { p.chat_completion_source = m.source; p[field(m.source)] = m.model; }
    else { if (p.chat_completion_source) delete p[field(String(p.chat_completion_source))]; for (const k of CONN_FIELDS) delete p[k]; }
    await pm.savePreset(name, p, { skipUpdate: true });
    list.presets[idx] = p;
    return true;
  } catch (e) {
    console.error('[RedBird] could not save the preset model', e);
    return false;
  }
});

/** ST's 「预设绑定连接」: switching presets also switches API + model when on. */
export function presetBindsConnection(): boolean {
  return !!oai()?.bind_preset_to_connection;
}

/**
 * job 里酒馆换预设时不动 API、地址和模型：酒馆套用预设的那一下，关掉「将预设与 API 配置绑定」。
 * 不能整个 job 都关：酒馆可能弹窗等玩家回答，这时存了盘再刷新页面，开关就一直关着了。
 */
export async function withoutPresetBinding<T>(job: () => Promise<T>): Promise<T> {
  const s = oai();
  if (!s?.bind_preset_to_connection) return job();
  const { eventSource: es, eventTypes: et } = ctx();
  let applying = 0;
  const off = () => { applying++; s.bind_preset_to_connection = false; };
  const on = () => { applying = Math.max(0, applying - 1); if (!applying) s.bind_preset_to_connection = true; };
  es.makeFirst(et.OAI_PRESET_CHANGED_BEFORE, off);
  es.makeFirst(et.OAI_PRESET_CHANGED_AFTER, on);
  try { return await job(); } finally {
    // 旧版酒馆换预设时不等套用完就返回
    for (let i = 0; applying && i < 30; i++) await wait(100);
    es.removeListener(et.OAI_PRESET_CHANGED_BEFORE, off);
    es.removeListener(et.OAI_PRESET_CHANGED_AFTER, on);
    s.bind_preset_to_connection = true;
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Switch to an API + model with ST's own controls. Changing the API first needs that API's
 * key to be set already (ST keeps keys per API). Returns whether it ended up on that model.
 */
export function setModel(m: ModelChoice): Promise<boolean> {
  return track('model', () => switchModel(m));
}

async function switchModel(m: ModelChoice): Promise<boolean> {
  if (!modelsApply()) return false;
  const $ = window.jQuery;
  const before = remembered(currentModel());
  // 先换到那个 API（地址和密钥一起），再选模型
  const apiOk = !link || await link.go(m);
  if (apiOk && m.profile && !m.model) return true;
  if (apiOk && currentModel()?.source !== m.source && $) {
    $('#chat_completion_source').val(m.source).trigger('change');
    await wait(600);
  }
  // 服务商换不过去（那个扩展删了）就不换模型：同名的模型发到别的服务商不是玩家要的
  const providerOk = apiOk && (m.source !== 'custom' || m.provider === undefined || await useProvider(m.provider));
  // /model picks the closest-named model when there is no exact one, so only run it once the
  // exact model is in the list. Model lists load asynchronously after an API change: try a few times.
  for (let i = 0; providerOk && i < 8; i++) {
    // 只定了模型、跟随全局的：API 连着、列表里没有它，就不换。别的「自定义」照玩家填的名字用
    if (m.follow && notListed(m)) break;
    if (hasModelOption(m)) {
      // 换 API 时已经带着对的模型：不用再选。「没选模型」的 OpenRouter 再选一次会选不上，又被当成没换成
      if (sameModel(currentModel(), m)) return true;
      await runSlash(`/model quiet=true ${slashQuote(m.model)}`);
      if (sameModel(currentModel(), m)) return true;
      break;
    }
    await wait(500);
  }
  // Not available (or a different one got picked): put back what was there.
  const back = m.base ?? before;
  if (back && !sameModel(currentModel(), back) && $) await putBack(back);
  return false;
}

async function putBack(before: ModelChoice): Promise<void> {
  const $ = window.jQuery;
  if ($) {
    await link?.go(before);
    if (currentModel()?.source !== before.source) { $('#chat_completion_source').val(before.source).trigger('change'); await wait(600); }
    if (before.source === 'custom' && before.provider !== undefined) await useProvider(before.provider);
    if (before.model && hasModelOption(before)) await runSlash(`/model quiet=true ${slashQuote(before.model)}`);
  }
}

/** Whether the model list of the API in use has exactly this model (custom endpoints take any id). */
function hasModelOption(m: ModelChoice): boolean {
  if (m.source === 'custom') return true;
  const want = m.model.trim().toLowerCase();
  return [...document.querySelectorAll<HTMLOptionElement>('#openai_api select[id^="model_"] option')]
    .some((o) => o.value.trim().toLowerCase() === want);
}

const MAIN_API_LABEL: Record<string, string> = { textgenerationwebui: 'Text Completion', novel: 'NovelAI', koboldhorde: 'AI Horde', kobold: 'KoboldAI' };
const TEXTGEN_LABEL: Record<string, string> = {
  ooba: 'Text Gen WebUI', mancer: 'Mancer', vllm: 'vLLM', aphrodite: 'Aphrodite', tabby: 'TabbyAPI', koboldcpp: 'KoboldCpp',
  togetherai: 'TogetherAI', llamacpp: 'llama.cpp', ollama: 'Ollama', infermaticai: 'InfermaticAI', dreamgen: 'DreamGen',
  openrouter: 'OpenRouter', featherless: 'Featherless', huggingface: 'HuggingFace', generic: t('通用'),
};

/** The API and model in use right now, for any of ST's API types (for the status bar). */
export function activeConnection(): { api: string; model: string } {
  const c = ctx();
  const main = String(c.mainApi ?? '');
  const online = String(c.onlineStatus ?? '');
  if (main === 'openai') {
    const src = String(oai()?.chat_completion_source ?? '');
    // 实在读不到时，用酒馆连上 API 后显示的状态（连上时一般就是模型名）
    const fallback = online && online !== 'no_connection' ? online : '';
    return { api: SOURCE_LABEL[src] ?? (src || 'Chat Completion'), model: currentModel()?.model || fallback };
  }
  const model = online && online !== 'no_connection' ? online : '';
  if (main === 'textgenerationwebui') {
    const type = String(c.textCompletionSettings?.type ?? '');
    return { api: type ? (TEXTGEN_LABEL[type] ?? type) : 'Text Completion', model };
  }
  return { api: MAIN_API_LABEL[main] ?? (main || 'API'), model };
}

// --------------------------------------------------- 换预设时模型被换掉 ---
// 酒馆的「将预设与 API 配置绑定」默认开着：换预设时会把预设文件里存的 API 和模型也换上，
// 预设里没存模型的话，模型就被清空了，而且什么都不说。这里在换完后对比一下，变了就提示，点一下能换回去。

let quiet = 0;

/** Run a switch the toolbox meant to make (e.g. a card's recommended preset + model): no warning for it. */
export async function withoutModelGuard<T>(fn: () => Promise<T>): Promise<T> {
  quiet++;
  try { return await fn(); } finally { quiet--; }
}

/** 没换成时说什么。确实知道是这个 API 没有它，才这么说 */
export function missedText(m: ModelChoice): string {
  const now = currentModel();
  return m.follow && m.base && sameModel(now, m.base) && notListed(m) ? t('「{api}」没有 {model}，当前使用 {now}。', { api: modelSub(m), model: m.model, now: now!.model })
    : t('没能换成 {model}。点这里打开「API 设置」。', { model: modelLabel(m) });
}

export function installModelGuard(): void {
  const c = ctx();
  const et = c.eventTypes;
  if (!et?.OAI_PRESET_CHANGED_BEFORE || !et?.OAI_PRESET_CHANGED_AFTER) return;
  let before: ModelChoice | null = null;
  let global: ModelChoice | null = null;
  let ours = false; // 工具箱自己换的预设：它会接着换模型
  c.eventSource.on(et.OAI_PRESET_CHANGED_BEFORE, (e: Any) => {
    before = remembered(currentModel());
    global = rules.global();
    ours = quiet > 0;
    // 卡用着自己的模型，或者这个预设绑定了 API（下面接着换）：不让酒馆先换来源、地址和模型，
    // 它不换密钥，会拿现在的密钥去连预设里写的地址。e.preset 是酒馆这一次用的副本，不会存回去
    const own = presetBindsConnection() ? presetConnection(String(e?.presetName ?? '')) : null;
    if (e?.preset && e.settingsToUpdate && (own?.profile || own?.follow || rules.cardOwn())) for (const [k, v] of Object.entries<Any>(e.settingsToUpdate)) if (v?.[3]) delete e.preset[k];
  });
  c.eventSource.on(et.OAI_PRESET_CHANGED_AFTER, () => {
    const prev = before;
    const base = global && !sameModel(global, prev) ? global : prev;
    before = null;
    if (ours) return;
    setTimeout(() => {
      if (quiet > 0) return;
      const now = currentModel();
      // 这个预设绑定了某个 API：酒馆只换来源和模型，地址和密钥在这里接着换
      const own = presetBindsConnection() ? presetConnection(String(c.getPresetManager?.('openai')?.getSelectedPresetName?.() ?? '')) : null;
      // 优先顺序：角色卡 > 预设
      if (rules.cardOwn()) { if (!prev?.model) return; if (!sameModel(prev, now)) void rules.turn(() => withoutModelGuard(() => setModel(prev))); return; }
      const s = settings();
      if (own?.profile || own?.follow) {
        // 连着换几个有绑定的预设时，记着的还是最开始那个
        const kept = s.beforePresetApi;
        const was = kept && sameModel(kept.own, prev) ? kept.was : base;
        // 换之前没选模型：没有可以换回的，只换上预设绑定的
        if (!was && own.follow) return;
        const to = was ? followed(own, was) : own;
        s.beforePresetApi = was ? { was, own: to } : null;
        c.saveSettingsDebounced();
        if (!sameModel(to, now)) void rules.turn(() => withoutModelGuard(() => setModel(to))).then((ok) => { if (!ok) toast('warning', missedText(to), t('模型'), { onclick: () => rules.open?.() }); });
        return;
      }
      if (!prev?.model) return;
      const back = s.beforePresetApi;
      if (back) {
        s.beforePresetApi = null;
        c.saveSettingsDebounced();
        // 这个预设没写用什么 API，换以前用的还是上一个预设绑定的：换回原来的。中途玩家自己换过 API 的，不动
        if (!own?.source && sameModel(back.own, prev)) {
          void rules.turn(() => withoutModelGuard(() => setModel(back.was))).then((ok) => {
            if (!ok) toast('error', t('没能换回 {model}。请在「API 设置」里选一个模型。', { model: modelLabel(back.was) }), t('模型'));
          });
          return;
        }
      }
      if (sameModel(prev, now)) return;
      // 预设里没存模型 → 模型被清空，没法聊天，没人想要这个结果：直接换回原来的，说一声
      if (!now?.model) {
        void rules.turn(() => withoutModelGuard(() => setModel(prev))).then((ok) => {
          if (ok) toast('info', t('已换回 {model}。这个预设里没存模型，换预设时模型被清空了。', { model: modelLabel(prev) }), t('模型'));
          else toast('warning', t('模型被清空了，没能自动换回 {model}。请在「API 设置」里选一个模型。', { model: modelLabel(prev) }), t('模型变了'), { timeOut: 15000 });
        });
        return;
      }
      toast('warning', t('换预设时，模型从 {prev} 换成了 {now}，因为这个预设自己带着模型。点这里换回 {prev}。', { prev: modelLabel(prev), now: modelLabel(now) }), t('模型变了'), {
        timeOut: 15000,
        extendedTimeOut: 8000,
        onclick: () => {
          void rules.turn(() => withoutModelGuard(() => setModel(prev))).then((ok) => {
            toast(ok ? 'success' : 'error', ok ? t('已换回 {model}。', { model: modelLabel(prev) }) : t('没能换回 {model}。请在「API 设置」里选一个模型。', { model: modelLabel(prev) }), t('模型'));
          });
        },
      });
    }, 400);
  });
}
