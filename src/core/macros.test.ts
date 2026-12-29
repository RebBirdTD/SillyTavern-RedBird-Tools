import { describe, expect, it } from 'vitest';
import { CARD_MACRO, SIDE_EFFECT_MACRO, withFormat } from './macros';

describe('SIDE_EFFECT_MACRO', () => {
  it('变量的简写和删除也算，只读的不算', () => {
    for (const t of ['{{.visits++}}', '{{$route = B}}', '{{.x ??= 1}}', '{{deletevar::a}}', '{{flushglobalvar::a}}', '{{setvarkey::a::b::c}}', '{{setglobalvarkey::a::b::c}}']) expect(SIDE_EFFECT_MACRO.test(t)).toBe(true);
    for (const t of ['{{.visits}}', '{{$route == B}}']) expect(SIDE_EFFECT_MACRO.test(t)).toBe(false);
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
    for (const t of ['{{description}}', '{{ Persona }}', '{{charVersion}}', '{{char_version}}', '{{#if scenario}}x{{/if}}', '{{mesExamplesRaw}}']) expect(CARD_MACRO.test(t)).toBe(true);
    for (const t of ['{{char}} 和 {{user}}', 'description', '{{getvar::x}}', '{{lastMessage}}']) expect(CARD_MACRO.test(t)).toBe(false);
  });
  it('applies the scenario format the way SillyTavern does', () => {
    expect([withFormat('地点：{{scenario}}', 'scenario', '巴黎$&'), withFormat('', 'scenario', '巴黎'), withFormat('地点：{{scenario}}', 'scenario', '')]).toEqual(['地点：巴黎$&', '巴黎', '']);
  });
});
