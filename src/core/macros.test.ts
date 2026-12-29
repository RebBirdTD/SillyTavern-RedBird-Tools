import { describe, expect, it } from 'vitest';
import { CARD_MACRO, SIDE_EFFECT_MACRO, withFormat } from './macros';

describe('SIDE_EFFECT_MACRO', () => {
  it('变量的简写和删除也算，只读的不算', () => {
    for (const t of ['{{.visits++}}', '{{$route = B}}', '{{.x ??= 1}}', '{{deletevar::a}}', '{{flushglobalvar::a}}', '{{setvarkey::a::b::c}}', '{{setglobalvarkey::a::b::c}}', '{{setvarindex::a::b::c}}', '{{#setvar::a}}b{{/setvar}}', '{{. turn++}}', '{{$ score += 1}}', '{{.x--}}']) expect(SIDE_EFFECT_MACRO.test(t)).toBe(true);
    for (const t of ['{{.visits}}', '{{$route == B}}', '{{// random notes}}', '{{.foo--bar}}']) expect(SIDE_EFFECT_MACRO.test(t)).toBe(false);
  });
  it('catches macros that change variables or give a different result each time', () => {
    for (const t of ['{{setvar::a::1}}', '{{incvar::turn}}', '{{decvar::x}}', '{{addvar::x::2}}', '{{setglobalvar::a::1}}', '{{ random::a,b }}', '{{roll:d6}}', '{{pick::a,b}}', '回合 {{incvar::turn}} 开始']) {
      expect(SIDE_EFFECT_MACRO.test(t)).toBe(true);
    }
  });
  it('leaves read-only macros alone', () => {
    for (const t of ['{{user}}', '{{char}}', '{{getvar::x}}', '{{getglobalvar::x}}', '{{randomize}}', '没有宏']) {
      expect(SIDE_EFFECT_MACRO.test(t)).toBe(false);
    }
  });
});

describe('card macros and formats', () => {
  it('knows which texts need the card', () => {
    for (const t of ['{{description}}', '{{ Persona }}', '{{charVersion}}', '{{char_version}}', '{{#if scenario}}x{{/if}}', '{{if !persona}}x{{/if}}', '{{greeting::1}}', '{{#if:scenario}}x{{/if}}', '{{if::!persona}}x{{/if}}', '{{version}}', '{{systemPrompt}}', '{{setvar::a::{{scenario}}}}', '{{mesExamplesRaw}}']) expect(CARD_MACRO.test(t)).toBe(true);
    for (const t of ['{{char}} 和 {{user}}', 'description', '{{getvar::x}}', '{{lastMessage}}', '{{getvar::scenario}}', '{{charIfNotGroup}}', '{{.persona}}', '{{// scenario notes}}']) expect(CARD_MACRO.test(t)).toBe(false);
  });
  it('applies the scenario format the way SillyTavern does', () => {
    expect([withFormat('地点：{{scenario}}', 'scenario', '巴黎$&'), withFormat('', 'scenario', '巴黎'), withFormat('地点：{{scenario}}', 'scenario', '')]).toEqual(['地点：巴黎$&', '巴黎', '']);
  });
});

it('stays fast on very long runs of spaces', () => {
  const t0 = performance.now();
  for (const x of ['{{if', '{{', '{{.', '{{.a', '{{setvar']) for (const re of [CARD_MACRO, SIDE_EFFECT_MACRO]) re.test(x + ' '.repeat(50_000) + 'x}}');
  re_dashes();
  expect(performance.now() - t0).toBeLessThan(300);
});
const re_dashes = () => SIDE_EFFECT_MACRO.test('{{.' + 'a-'.repeat(5_000) + '}}');
