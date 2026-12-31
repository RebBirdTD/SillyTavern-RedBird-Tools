/**
 * 一条消息依次经过了哪些正则、每条改了什么。规则和酒馆的 getRegexedString 一样，只算不改。
 * 「显示」和「发给 AI」各算各的：两个「只改」都没勾的正则在消息存下来之前就跑完了，不在这里面。
 */
import { findSource, previewRegex, type RegexHit, type RegexLike, type RegexNames } from './regexList';
import { checkRegex } from './regexText';

export type TraceMode = 'show' | 'send';
/** 没有改动的原因：停用、所在的预设或角色卡没允许、写法有错、不用在这类文字上、楼层不在范围里、没找到、替换后一样 */
export type TraceWhy = 'off' | 'blocked' | 'broken' | 'place' | 'depth' | 'none' | 'same';
export interface TraceIn<S extends string> { scope: S; allowed: boolean; script: RegexLike }
export interface TraceStep<S extends string> {
  scope: S; script: RegexLike;
  /** 改动了的地方。没有改动是空的，原因在 why */
  hits: RegexHit[];
  why?: TraceWhy;
  /** 这条运行前的文字，hits 里的位置按它算 */
  before: string;
  /** 用了 {{user}} {{char}} 以外的宏：酒馆里的结果可能不同 */
  macros: boolean;
  /** 和前面第几步完全一样（两条都改了） */
  twin?: number;
}
export interface TraceOpts { mode: TraceMode; placement: number; depth: number; names: RegexNames }

/** 直接改写存档原文的：显示和发送时都不再运行 */
export const rewrites = (s: RegexLike): boolean => !s.markdownOnly && !s.promptOnly;
export const usedOn = (s: RegexLike, placement: number): boolean => Array.isArray(s.placement) && s.placement.includes(placement);

const what = (s: RegexLike): string => JSON.stringify([s.findRegex, s.replaceString ?? '', s.trimStrings ?? [], Number(s.substituteRegex ?? 0)]);
// 旧写法 <USER>、<BOT> 酒馆也会换
const otherMacro = (s: RegexLike): boolean => {
  const find = Number(s.substituteRegex ?? 0) ? String(s.findRegex ?? '') : '';
  return /{{(?!(?:user|char|match)}})|<(?:user|bot|char|group|charifnotgroup)>/i.test([find, s.replaceString ?? '', ...(Array.isArray(s.trimStrings) ? s.trimStrings : [])].join('\n'));
};

function inDepth(s: RegexLike, depth: number): boolean {
  const min = s.minDepth as number | null | undefined, max = s.maxDepth as number | null | undefined;
  if (min !== null && !Number.isNaN(Number(min)) && Number(min) >= -1 && depth < Number(min)) return false;
  return !(max !== null && !Number.isNaN(Number(max)) && Number(max) >= 0 && depth > Number(max));
}

export function traceRegex<S extends string>(list: TraceIn<S>[], text: string, { mode, placement, depth, names }: TraceOpts): { steps: TraceStep<S>[]; out: string } {
  const seen = new Map<string, number>();
  const steps: TraceStep<S>[] = [];
  let now = text;
  for (const { scope, allowed, script } of list) {
    if (!(mode === 'show' ? script.markdownOnly : script.promptOnly)) continue;
    const step: TraceStep<S> = { scope, script, hits: [], before: now, macros: false };
    steps.push(step);
    const src = findSource(script, names);
    step.why = script.disabled ? 'off' : !allowed ? 'blocked' : !src || checkRegex(src).error ? 'broken' : !usedOn(script, placement) ? 'place' : !inDepth(script, depth) ? 'depth' : undefined;
    // 查找里有别的宏：酒馆换掉以后可能就对了，不能只说写法有错
    if (step.why === 'broken') step.macros = otherMacro({ findRegex: script.findRegex, substituteRegex: script.substituteRegex });
    if (step.why) continue;
    const all: RegexHit[] = [];
    const next = previewRegex(script, now, names, all);
    step.hits = all.filter((h) => h.from !== h.to);
    // 没找到时，只看查找里有没有别的宏：替换成什么不影响找不找得到
    step.macros = otherMacro(all.length ? script : { findRegex: script.findRegex, substituteRegex: script.substituteRegex });
    if (!step.hits.length) { step.why = all.length ? 'same' : 'none'; continue; }
    const key = what(script), first = seen.get(key);
    if (first === undefined) seen.set(key, steps.length - 1); else step.twin = first;
    now = next;
  }
  return { steps, out: now };
}
