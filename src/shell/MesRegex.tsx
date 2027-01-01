/** 「查看正则改动」：一楼消息的显示、发给 AI 的内容，按先后被哪几条正则改过，改了什么。只看，不改聊天。 */
import { signal } from '@preact/signals';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { rewrites, traceRegex, usedOn, type TraceIn, type TraceMode, type TraceStep, type TraceWhy } from '../core/regexTrace';
import type { RegexHit } from '../core/regexList';
import { isAllowed, ownerName, PLACE, RX_SCOPES, rxTick, scriptsOf, type RxScope } from '../ext/regex';
import { showEnabled } from '../ext/RegexPanel';
import { extMode } from '../ext/state';
import { t } from '../i18n/i18n';
import { ctx, currentCharacter, type Any } from '../st/st';
import { thumbnailUrl } from '../tools/cards/cards';
import { Btn } from '../ui/Btn';
import { Empty } from '../ui/common';
import { Fold, FoldHead } from '../ui/Fold';
import { ListRow } from '../ui/ListRow';
import { editRegex, openRegexManager } from '../ui/pages/GlobalPage';
import { Sheet } from '../ui/Sheet';

const at = signal<number | null>(null);
/** 显示时过正则的文字。「AI 回复开头」设成不显示时，酒馆先把它去掉 */
function shownText(m: Any): string {
  const s = String(m.extra?.display_text || m.mes || ''), pu = ctx().powerUserSettings, c = ctx();
  const bias = String(pu?.user_prompt_bias ?? '').replace(/{{(user|char)}}/gi, (_, k: string) => String((k.toLowerCase() === 'user' ? c.name1 : c.name2) ?? ''));
  return bias && !pu?.show_user_prompt_bias && !m.is_user && m.name && s.startsWith(bias) ? s.slice(bias.length) : s;
}
export const openMesRegex = (id: number): void => { at.value = id; };

/** 酒馆自己的提示消息不过正则 */
const SYSTEM = 'SillyTavern System';
const regexOn = (): boolean => !ctx().extensionSettings?.disabledExtensions?.includes('regex');
const all = (): TraceIn<RxScope>[] => RX_SCOPES.flatMap((scope) => { const allowed = isAllowed(scope); return scriptsOf(scope).map((script) => ({ scope, allowed, script })); });
/** 有正则可看才在菜单里列出来 */
export const canSeeRegex = (m: Any): boolean => !!m && !(m.is_system && m.name === SYSTEM) && regexOn() && RX_SCOPES.some((s) => scriptsOf(s).length > 0);

export function MesRegexHost() {
  const id = at.value;
  return id === null || !ctx().chat[id] ? null : <MesRegex key={id} id={id} />;
}

const nameOf = (s: Any): string => s.scriptName || t('(未命名正则)');
const WHY: Record<TraceWhy, () => string> = {
  off: () => t('已停用'), blocked: () => t('未允许运行'), broken: () => t('查找写法有错'), place: () => t('不用在这类消息上'),
  depth: () => t('不在设定的楼层范围内'), none: () => t('没有找到要替换的内容'), same: () => t('替换后内容相同'),
};

function Source({ scope }: { scope: RxScope }) {
  if (scope === 'global') return <><i class="fa-solid fa-globe" aria-hidden="true" /> {t('全局')}</>;
  if (scope === 'preset') return <><i class="fa-solid fa-sliders" aria-hidden="true" /> {ownerName(scope)}</>;
  return <><img class="rbt-mrx-av" src={thumbnailUrl(String(currentCharacter()?.avatar ?? ''))} alt="" /> {ownerName(scope)}</>;
}

/** 一处改动：前后各带几个字，认得出在哪 */
const NEAR = 24, FEW = 3;
function Change({ hit, before }: { hit: RegexHit; before: string }) {
  const end = hit.at + hit.from.length;
  const pre = before.slice(Math.max(0, hit.at - NEAR), hit.at), post = before.slice(end, end + NEAR);
  const box = (s: string, cls: string) => <pre class="rbt-mrx-t" tabIndex={0}>{hit.at > NEAR && '…'}{pre}<mark class={cls}>{s}</mark>{post}{end + NEAR < before.length && '…'}</pre>;
  return (
    <div class="rbt-mrx-c">
      {hit.from && <><small>{hit.to ? t('替换前') : t('删除了')}</small>{box(hit.from, 'was')}</>}
      {hit.to && <><small>{hit.from ? t('替换后') : t('加上了')}</small>{box(hit.to, 'now')}</>}
    </div>
  );
}

/** 打开这条正则的编辑页，叠在这个窗口上面；关掉后回来，结果已经重算 */
function edit({ scope, script }: TraceStep<RxScope>): void {
  // 酒馆自己的编辑界面可能开在这个窗口下面：先关掉
  if (extMode.peek() !== 'red') at.value = null;
  editRegex(scope, String(script.id));
}

function Step({ step, twin }: { step: TraceStep<RxScope>; twin?: TraceStep<RxScope> }) {
  const [open, setOpen] = useState(false);
  const [upTo, setUpTo] = useState(FEW);
  const { hits, script, scope } = step;
  return (
    <div class="rbt-side-card rbt-side-fold">
      <FoldHead level="card" title={nameOf(script)} open={open} onToggle={() => setOpen(!open)}
        sub={<><Source scope={scope} /> · {t('改了 {n} 处', { n: hits.length })}{twin && <span class="rbt-mrx-twin">{t('和前面的「{name}」相同，又改了一遍', { name: nameOf(twin.script) })}</span>}</>} />
      {open && <div class="rbt-side-foldbody rbt-mrx-b">
        {hits.slice(0, upTo).map((h) => <Change key={h.at} hit={h} before={step.before} />)}
        {step.macros && <small class="rbt-mrx-note">{t('这里只替换 {{user}} 和 {{char}}，其他宏原样显示。')}</small>}
        <div class="rbt-mrx-f">
          {hits.length > upTo && <Btn small onClick={() => setUpTo(upTo + 100)}>{t('显示另外 {n} 处', { n: Math.min(hits.length - upTo, 100) })}</Btn>}
          <Btn small onClick={() => edit(step)}>{t('编辑这条正则')}</Btn>
        </div>
      </div>}
    </div>
  );
}

function MesRegex({ id }: { id: number }) {
  const [tick, redraw] = useState(0);
  const m = useRef<Any>(ctx().chat[id]).current;
  const [mode, setMode] = useState<TraceMode>('show');
  const close = () => { at.value = null; };
  useEffect(() => {
    const { eventSource, eventTypes: e } = ctx();
    const gone = [e.CHAT_CHANGED, e.MESSAGE_DELETED].filter(Boolean);
    const again = [e.MESSAGE_EDITED, e.MESSAGE_UPDATED, e.MESSAGE_SWIPED, e.MESSAGE_RECEIVED, e.MESSAGE_SENT, e.PRESET_CHANGED].filter(Boolean);
    const draw = () => redraw((x) => x + 1);
    for (const n of gone) eventSource.on(n, close);
    for (const n of again) eventSource.on(n, draw);
    return () => { for (const n of gone) eventSource.removeListener(n, close); for (const n of again) eventSource.removeListener(n, draw); };
  }, []);

  const hidden = mode === 'send' && !!m.is_system;
  const text = mode === 'show' ? shownText(m) : String(m.mes || '');
  // 旁白显示时按「斜杠命令」算，发给 AI 时酒馆按 AI 回复算
  const placement = m.is_user ? PLACE.user : mode === 'show' && m.extra?.type === 'narrator' ? PLACE.slash : PLACE.ai;
  const { steps, direct } = useMemo(() => {
    const list = all();
    // 发给 AI 时，函数调用的记录也占一楼
    const tools = mode === 'send' && !!ctx().isToolCallingSupported?.();
    const depth = ctx().chat.slice(id + 1).filter((x: Any) => !x.is_system || (tools && Array.isArray(x.extra?.tool_invocations))).length;
    return {
      steps: hidden ? [] : traceRegex(list, text, { mode, placement, depth, names: { user: String(ctx().name1 ?? ''), char: String(ctx().name2 || (ctx().groupId && !m.is_user && m.name) || ''), /* 群聊里没人在说话时，酒馆的角色名是空的 */ author: mode === 'show' ? String(m.name ?? '') : undefined } }).steps,
      direct: list.filter((x) => x.allowed && !x.script.disabled && rewrites(x.script) && usedOn(x.script, m.is_user ? PLACE.user : m.extra?.type === 'narrator' ? PLACE.slash : PLACE.ai)).length,
    };
  }, [mode, text, placement, hidden, tick, rxTick.value]);
  const did = steps.filter((s) => s.hits.length), idle = steps.filter((s) => !s.hits.length);
  const tab = (k: TraceMode, label: string) => <button type="button" role="radio" aria-checked={mode === k} class={mode === k ? 'on' : ''} onClick={() => setMode(k)}>{label}</button>;

  return (
    <Sheet title={t('正则改动')} sub={t('第 {n} 楼 · {name}', { n: id, name: m.name })} wide onClose={close}>
      <div class="rbt-mrx">
        <span class="rbt-vseg" role="radiogroup" aria-label={t('看哪一份')}>{tab('show', t('显示@@给玩家看'))}{tab('send', t('发给 AI'))}</span>
        {hidden ? <Empty>{t('这条消息对 AI 隐藏，不会发送')}</Empty> : <>
          {did.length ? did.map((s) => <Step key={`${mode}:${s.scope}:${s.script.id}`} step={s} twin={s.twin === undefined ? undefined : steps[s.twin]} />) : <Empty>{t('没有正则改动这条消息')}</Empty>}
          {direct > 0 && <p class="rbt-mrx-note">{t('另有 {n} 条正则会直接改写存档原文，这里看不出它们是否改过这条消息。', { n: direct })}</p>}
          {mode === 'send' && !!ctx().groupId && <p class="rbt-mrx-note">{t('群聊中，成员角色卡自带的正则不在这里列出，用到 {{char}} 的结果也可能不同。')}</p>}
          {idle.length > 0 && <Fold key={mode} level="note" title={t('没有改动这条消息的正则 · {n}', { n: idle.length })}>
            <div>{idle.map((s) => <ListRow key={`${s.scope}:${s.script.id}`} name={nameOf(s.script)} onClick={() => edit(s)}
              sub={<><Source scope={s.scope} /> · {WHY[s.why!]()}{s.macros && <> · {t('用了其他宏，结果可能和酒馆不同')}</>}</>} />)}</div>
          </Fold>}
        </>}
        <Btn class="rbt-mrx-go" onClick={() => { at.value = null; showEnabled(); openRegexManager(); }}>{t('打开正则面板')} <i class="fa-solid fa-chevron-right" aria-hidden="true" /></Btn>
      </div>
    </Sheet>
  );
}
