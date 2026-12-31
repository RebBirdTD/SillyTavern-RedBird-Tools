import { describe, expect, it } from 'vitest';
import { traceRegex, type TraceIn, type TraceOpts } from './regexTrace';

const names = { user: 'Ann', char: 'Bo' };
const opts: TraceOpts = { mode: 'show', placement: 2, depth: 0, names };
const rx = (o: Record<string, unknown>, allowed = true): TraceIn<string> => ({ scope: 'global', allowed, script: { placement: [2], markdownOnly: true, replaceString: '', ...o } });
const why = (l: TraceIn<string>[], o: Partial<TraceOpts> = {}, text = 'a b a') => traceRegex(l, text, { ...opts, ...o }).steps.map((s) => s.why);

describe('traceRegex', () => {
  it('feeds each result to the next one and reports where it changed', () => {
    const r = traceRegex([rx({ findRegex: '/a/g', replaceString: 'x' }), rx({ findRegex: '/x b/', replaceString: '{{user}}' })], 'a b a', opts);
    expect(r.out).toBe('Ann x');
    expect(r.steps[0].hits).toEqual([{ at: 0, from: 'a', to: 'x' }, { at: 4, from: 'a', to: 'x' }]);
    expect(r.steps[1]).toMatchObject({ before: 'x b x', hits: [{ at: 0, from: 'x b', to: 'Ann' }] });
  });
  it('finds the position when the regex has named groups', () => {
    expect(traceRegex([rx({ findRegex: '/(?<w>b)/', replaceString: '$<w>!' })], 'a b', opts).steps[0].hits).toEqual([{ at: 2, from: 'b', to: 'b!' }]);
  });
  it('runs only the ones for this view; ones that rewrite the saved text are left out', () => {
    const l = [rx({ findRegex: 'a' }), rx({ findRegex: 'a', markdownOnly: false, promptOnly: true }), rx({ findRegex: 'a', promptOnly: true }), rx({ findRegex: 'a', markdownOnly: false })];
    expect(why(l)).toHaveLength(2);
    expect(why(l, { mode: 'send' })).toHaveLength(2);
  });
  it('says why a regex changed nothing', () => {
    expect(why([rx({ findRegex: 'a', disabled: true }), rx({ findRegex: 'a' }, false), rx({ findRegex: '/(a/' }), rx({ findRegex: '' }), rx({ findRegex: 'a', placement: [1] }), rx({ findRegex: 'z' }), rx({ findRegex: 'b', replaceString: 'b' })]))
      .toEqual(['off', 'blocked', 'broken', 'broken', 'place', 'none', 'same']);
  });
  it('checks the pattern after names are filled in, like SillyTavern', () => {
    expect(why([rx({ findRegex: '/{{char}}/gu', substituteRegex: 2 })], {}, 'Bo')).toEqual([undefined]);
    expect(why([rx({ findRegex: '/{{char}}/g', substituteRegex: 1 })], { names: { user: 'Ann', char: 'Bo(' } }, 'Bo(')).toEqual(['broken']);
  });
  it('warns about other macros even when nothing matched', () => {
    expect(traceRegex([rx({ findRegex: '/{{lastMessageId}}/', substituteRegex: 1 })], 'a', opts).steps[0]).toMatchObject({ why: 'none', macros: true });
    expect(traceRegex([rx({ findRegex: '/{{lastMessageId}}/gu', substituteRegex: 1 })], 'a', opts).steps[0]).toMatchObject({ why: 'broken', macros: true });
  });
  it('uses the author of the message for {{char}} in trimmed text', () => {
    expect(traceRegex([rx({ findRegex: '/Ann: hi/', replaceString: '$0', trimStrings: ['{{char}}: '] })], 'Ann: hi', { ...opts, names: { ...names, author: 'Ann' } }).out).toBe('hi');
  });
  it('reads the depth range like SillyTavern', () => {
    const d = (minDepth: unknown, maxDepth: unknown, depth: number) => why([rx({ findRegex: 'a', minDepth, maxDepth })], { depth })[0];
    expect([d(null, null, 9), d(undefined, undefined, 9), d(2, null, 1), d(2, null, 2), d(null, 3, 4), d(null, 3, 3), d(null, -1, 9), d(-5, null, 0), d(NaN, NaN, 3)])
      .toEqual([undefined, undefined, 'depth', undefined, 'depth', undefined, undefined, undefined, undefined]);
  });
  it('points out an identical one only when it changed the text again', () => {
    const wrap = { findRegex: '/^[^]*$/', replaceString: '<i>$0</i>' };
    expect(traceRegex([rx(wrap), rx({ findRegex: 'q' }), rx(wrap)], 'a', opts).steps.map((s) => s.twin)).toEqual([undefined, undefined, 0]);
    expect(traceRegex([rx({ findRegex: '/a/g' }), rx({ findRegex: '/a/g' })], 'a b', opts).steps[1]).toMatchObject({ hits: [], why: 'none' });
    expect(traceRegex([rx({ findRegex: '/a/g' }), rx({ findRegex: '/a/g' })], 'a b', opts).steps[1].twin).toBeUndefined();
  });
  it('marks macros it does not run', () => {
    const m = (o: Record<string, unknown>) => traceRegex([rx({ findRegex: 'a', ...o })], 'a', opts).steps[0].macros;
    expect([m({ replaceString: '{{user}}{{match}}' }), m({ replaceString: '{{random::1::2}}' }), m({ replaceString: '<USER>' }), m({ findRegex: '/a|{{time}}/' }), m({ findRegex: '/a|{{time}}/', substituteRegex: 1 })])
      .toEqual([false, true, true, false, true]);
  });
});
