/**
 * 「参数设置」：面板上一行写最常看的四项，点开是全部参数。
 * 每一项都是酒馆面板里那个输入框的另一个样子（读它的值、改完发它的事件），现在的 API 没有的不列。
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { t } from '../i18n/i18n';
import { Ruler } from '../ui/Ruler';
import { Select } from '../ui/pages/setupParts';
import { Sheet } from '../ui/Sheet';
import { CheckLine, OptNum, Row } from '../wi/Editor';
import { applies, bump, field, oai, psTick, setField } from './bridge';
import { psMode } from './mode';

/** 打开着没有；'context' / 'reply'：打开后滚到那一项让它亮一下（花费明细里的「修改 ↗」） */
export const paramsOpen = signal<'' | 'open' | 'context' | 'reply'>('');

const val = (id: string): string => String(field(id)?.value ?? '');
const nval = (id: string): number => Number(val(id)) || 0;
const fmt = (n: number) => n.toLocaleString('en-US');

export function ParamsRow({ name }: { name: string }) {
  void psTick.value;
  const s = oai();
  const facts: [string, string][] = [
    [t('上下文'), fmt(Number(s.openai_max_context) || 0)], [t('最大回复'), fmt(Number(s.openai_max_tokens) || 0)],
    ...(applies('temp_openai') ? [[t('温度'), Number(s.temp_openai).toFixed(2)] as [string, string]] : []), [t('流式传输'), s.stream_openai ? t('开') : t('关')],
  ];
  return <>
    <button type="button" class="rbt-ps-params" aria-haspopup="dialog" onClick={() => { paramsOpen.value = 'open'; }}>
      <b>{t('参数设置')}</b>
      <span class="rbt-ps-facts">{facts.map(([k, v]) => <span key={k}>{k} <em>{v}</em></span>)}</span>
      <i class="fa-solid fa-chevron-right" aria-hidden="true" />
    </button>
    {paramsOpen.value && <Sheet title={t('参数设置')} sub={t('{name} · 点「保存」后写进预设', { name })} wide onClose={() => { paramsOpen.value = ''; }}><Params /></Sheet>}
  </>;
}

const CTX_STOPS = [4096, 8192, 16384, 32768, 65536, 131072, 200000, 400000, 1000000];
const REPLY_STOPS = [256, 512, 1024, 2048, 4096, 8192, 16384, 32768, 65536];

function Num({ id, label, min, max, typeMax, step, digits, stops, unit }: { id: string; label: string; min?: number; max?: number; typeMax?: number; step?: number; digits?: number; stops?: number[]; unit?: string }) {
  if (!applies(id)) return null;
  const el = field(id) as HTMLInputElement;
  const hi = max ?? (Number(el.max) || 100);
  return (
    <div class="rbt-wi-grow-row" data-param={id}>
      <span class="rbt-wi-gl">{label}</span>
      <Ruler label={label} value={nval(id)} min={min ?? (Number(el.min) || 0)} max={hi} typeMax={typeMax ?? hi} step={step} digits={digits} stops={stops} unit={unit} onChange={(v) => setField(id, v)} />
    </div>
  );
}
function Check({ id, label, detail }: { id: string; label: string; detail?: string }) {
  return applies(id) ? <CheckLine label={label} detail={detail} checked={!!(field(id) as HTMLInputElement).checked} onChange={(v) => setField(id, v)} /> : null;
}
function Pick({ id, label, options }: { id: string; label: string; options?: [string, string][] }) {
  // 酒馆禁用的（没开「请求思维链」时的「交错思维」）改了也不生效
  if (!applies(id) || (field(id) as HTMLSelectElement).disabled) return null;
  const own = [...((field(id) as HTMLSelectElement).options ?? [])].map((o) => ({ value: o.value, label: o.textContent?.trim() || o.value }));
  return <Row label={label}><Select title={label} end value={val(id)} options={options ? options.map(([value, l]) => ({ value, label: l })) : own} onChange={(v) => setField(id, v)} /></Row>;
}
/** 角色名称行为、续写后缀：酒馆是一组单选（藏着一个存值的框），点对应的那一个 */
function Radio({ of, label, options }: { of: string; label: string; options: [string, string, string][] }) {
  if (!applies(of)) return null;
  // 看存着的值，不看哪个单选亮着：换预设后，酒馆不更新续写后缀的单选
  const now = of === 'continue_postfix' ? ['', ' ', '\n', '\n\n'].indexOf(oai()[of]) : oai()[of];
  const cur = options.find(([id]) => val(id) === String(now))?.[0] ?? '';
  return <Row label={label}><Select title={label} end value={cur} options={options.map(([value, l, sub]) => ({ value, label: l, sub }))} onChange={(id) => setField(id, true)} /></Row>;
}

/** 一段文字：收起时写第一行，点开就地改 */
function Text({ id, label, restore }: { id: string; label: string; restore?: string }) {
  const [open, setOpen] = useState(false);
  if (!applies(id)) return null;
  const v = val(id);
  return (
    <div class="rbt-ps-text">
      <button type="button" class="rbt-ps-textbtn" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span><b>{label}</b>{!open && <small>{v.trim().split('\n')[0] || t('未填写')}</small>}</span><i class={`fa-solid ${open ? 'fa-chevron-up' : 'fa-chevron-down'}`} aria-hidden="true" />
      </button>
      {open && <>
        <textarea class="text_pole rbt-input rbt-wi-content" rows={4} data-macros aria-label={label} value={v} onInput={(e) => setField(id, (e.currentTarget as HTMLTextAreaElement).value)} />
        {restore && <button type="button" class="rbt-btn rbt-btn-small" onClick={() => { document.getElementById(restore)?.click(); bump(); }}><i class="fa-solid fa-arrow-rotate-left" aria-hidden="true" /> {t('恢复默认内容')}</button>}
      </>}
    </div>
  );
}

/** 一组：里面一项都不适用时整组不画 */
function Block({ title, ids, children }: { title: string; ids: string[]; children: ComponentChildren }) {
  return ids.some(applies) ? <section><h4>{title}</h4><div class="rbt-wi-grp">{children}</div></section> : null;
}

const UTIL: [string, string, string?][] = [
  ['impersonation_prompt_textarea', t('AI 帮答提示词'), 'impersonation_prompt_restore'], ['wi_format_textarea', t('世界书格式模板'), 'wi_format_restore'],
  ['scenario_format_textarea', t('场景格式模板'), 'scenario_format_restore'], ['personality_format_textarea', t('角色设定格式模板'), 'personality_format_restore'],
  ['group_nudge_prompt_textarea', t('群聊推进提示词模板'), 'group_nudge_prompt_restore'], ['newchat_prompt_textarea', t('新聊天'), 'newchat_prompt_restore'],
  ['newgroupchat_prompt_textarea', t('新群聊'), 'newgroupchat_prompt_restore'], ['newexamplechat_prompt_textarea', t('新示例聊天'), 'newexamplechat_prompt_restore'],
  ['continue_nudge_prompt_textarea', t('继续推进'), 'continue_nudge_prompt_restore'], ['send_if_empty_textarea', t('替换空消息')],
];

/**
 * 附加参数（酒馆 1.20 起）：每个 API 各存一份，不在预设里；只有「自定义」API 的跟着预设存。点开是酒馆自己的窗口。
 */
function ExtraParams() {
  const btn = document.getElementById('customize_additional_parameters');
  const badge = btn?.querySelector('.additional_parameters_count');
  const [n, setN] = useState(badge?.textContent?.trim() ?? '');
  useEffect(() => {
    if (!badge) return;
    const read = () => setN(badge.textContent?.trim() ?? '');
    const mo = new MutationObserver(read);
    mo.observe(badge, { childList: true, characterData: true, subtree: true });
    read();
    return () => mo.disconnect();
  }, [badge]);
  // 1.19 也有这个按钮，但只改「自定义」API 的；1.20 起才有数字，每个 API 都能用
  if (!btn || !badge) return null;
  return (
    <div class="rbt-ps-text">
      <button type="button" class="rbt-ps-textbtn" onClick={() => btn.click()}>
        <span><b>{t('附加参数')}{n && n !== '0' && <em class="rbt-ps-count">{n}</em>}</b><small>{oai()?.chat_completion_source === 'custom' ? t('「自定义」API 的会一起存进预设') : t('跟着 API 走，不存在预设里')}</small></span>
        <i class="fa-solid fa-chevron-right" aria-hidden="true" />
      </button>
    </div>
  );
}

function Params() {
  void psTick.value;
  const box = useRef<HTMLDivElement>(null);
  const [util, setUtil] = useState(false);
  useEffect(() => {
    const id = paramsOpen.peek() === 'context' ? 'openai_max_context' : paramsOpen.peek() === 'reply' ? 'openai_max_tokens' : '';
    const el = id && box.current?.querySelector(`[data-param="${id}"]`);
    if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('rbt-spot'); setTimeout(() => el.classList.remove('rbt-spot'), 2000); }
  }, []);
  const max = Number((field('openai_max_context') as HTMLInputElement | null)?.max) || 200000;
  const stops = [...CTX_STOPS.filter((x) => x < max), max];
  const seed = nval('seed_openai');
  return (
    <div class="rbt-wi-gs rbt-ps-gs" ref={box}>
      <div class="rbt-wi-gcols">
        <div>
          <Block title={t('长度')} ids={['openai_max_context']}>
            <Num id="openai_max_context" label={t('上下文')} stops={stops} max={max} unit="Token" />
            <Num id="openai_max_tokens" label={t('最大回复')} min={1} stops={REPLY_STOPS} max={65536} typeMax={128000} unit="Token" />
            <Check id="oai_max_context_unlocked" label={t('解锁上下文上限')} />
            <Num id="n_openai" label={t('备选回复')} min={1} max={8} typeMax={128} unit={t('条')} />
            <Pick id="openrouter_middleout" label={t('中间向外变换')} />
          </Block>
          <Block title={t('随机性')} ids={['temp_openai', 'top_p_openai', 'top_k_openai', 'freq_pen_openai', 'seed_openai']}>
            <Num id="temp_openai" label={t('温度')} step={0.01} digits={2} />
            <Num id="top_p_openai" label="Top P" step={0.01} digits={2} />
            <Num id="top_k_openai" label="Top K" />
            <Num id="min_p_openai" label="Min P" step={0.001} digits={3} />
            <Num id="top_a_openai" label="Top A" step={0.001} digits={3} />
            <Num id="freq_pen_openai" label={t('频率惩罚')} step={0.01} digits={2} />
            <Num id="pres_pen_openai" label={t('存在惩罚')} step={0.01} digits={2} />
            <Num id="repetition_penalty_openai" label={t('重复惩罚')} step={0.01} digits={2} />
            {applies('seed_openai') && <Row label={t('种子')}><OptNum label={t('种子')} value={seed < 0 ? null : seed} empty={t('随机')} min={-1} max={2147483647} onChange={(v) => setField('seed_openai', v ?? -1)} /></Row>}
          </Block>
          <Block title={t('回复')} ids={['stream_toggle']}>
            <Check id="stream_toggle" label={t('流式传输')} />
            <Pick id="openai_reasoning_effort" label={t('推理强度')} options={[['auto', t('自动')], ['min', t('极低')], ['low', t('低')], ['medium', t('中')], ['high', t('高')], ['max', t('极高')]]} />
            <Check id="openai_show_thoughts" label={t('请求思维链')} />
            <Pick id="openai_verbosity" label={t('回复详细程度')} options={[['auto', t('自动')], ['low', t('低')], ['medium', t('中')], ['high', t('高')]]} />
          </Block>
        </div>
        <div>
          <Block title={t('发送方式')} ids={['names_behavior', 'squash_system_messages']}>
            <Radio of="names_behavior" label={t('角色名称行为')} options={[['character_names_none', t('无'), t('不添加角色名称前缀')], ['character_names_default', t('默认'), t('群聊和过去的角色才加名称')], ['character_names_completion', t('补全对象'), t('只支持字母、数字、下划线，部分 API 不支持')], ['character_names_content', t('消息内容'), t('把角色名称加在消息内容前面')]]} />
            <Check id="squash_system_messages" label={t('压缩系统消息')} />
            <Check id="use_sysprompt" label={t('使用系统提示词')} />
            <Radio of="continue_postfix" label={t('续写后缀')} options={[['continue_postfix_none', t('无'), ''], ['continue_postfix_space', t('空格'), ''], ['continue_postfix_newline', t('换行'), ''], ['continue_postfix_double_newline', t('双换行'), '']]} />
            <Check id="continue_prefill" label={t('续写预填充')} />
            <Text id="claude_assistant_prefill" label={t('助手预填')} />
            <Text id="claude_assistant_impersonation" label={t('助手帮答预填')} />
          </Block>
          <Block title={t('功能')} ids={['openai_enable_web_search', 'openai_function_calling', 'openai_media_inlining', 'openai_request_images']}>
            <Check id="openai_enable_web_search" label={t('联网搜索')} />
            <Check id="openai_function_calling" label={t('函数调用')} />
            <Num id="tool_call_recurse_limit" label={t('函数调用次数上限')} />
            <Pick id="tool_reasoning_mode" label={t('交错思维')} />
            <Check id="openai_media_inlining" label={t('发送内联媒体')} />
            <Pick id="openai_inline_image_quality" label={t('图片画质')} options={[['auto', t('自动')], ['low', t('低')], ['high', t('高')]]} />
            <Check id="openai_request_images" label={t('请求内联图片')} />
            <Pick id="request_image_resolution" label={t('图片分辨率')} />
            <Pick id="request_image_aspect_ratio" label={t('图片长宽比')} />
          </Block>
          <section><h4>{t('更多')}</h4><div class="rbt-wi-grp">
            <div class="rbt-ps-text">
              <button type="button" class="rbt-ps-textbtn" aria-expanded={util} onClick={() => setUtil(!util)}><span><b>{t('实用提示词')}</b><small>{t('AI 帮答、新聊天、续写、群聊等 {n} 项', { n: UTIL.length })}</small></span><i class={`fa-solid ${util ? 'fa-chevron-up' : 'fa-chevron-down'}`} aria-hidden="true" /></button>
              {util && <div class="rbt-ps-util">{UTIL.map(([id, label, restore]) => <Text key={id} id={id} label={label} restore={restore} />)}</div>}
            </div>
            <ExtraParams />
            <Pick id="openai_logit_bias_preset" label={t('Logit 偏置')} />
            <div class="rbt-ps-text"><button type="button" class="rbt-ps-textbtn" onClick={() => { paramsOpen.value = ''; psMode.value = 'st'; }}><span><b>{t('Logit 偏置的词、别的扩展加的设置')}</b><small>{t('在原版界面里改')}</small></span><i class="fa-solid fa-chevron-right" aria-hidden="true" /></button></div>
          </div></section>
        </div>
      </div>
    </div>
  );
}
