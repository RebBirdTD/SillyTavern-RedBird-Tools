import { describe, expect, it } from 'vitest';
import { updateResult } from './updateResult';

describe('updateResult', () => {
  const r = (loaded: string, disk: string, latest: string, pulled: boolean) => updateResult({ loaded, disk, latest, pulled });
  it('a normal update asks to reload', () => expect(r('0.6.81', '0.6.83', '0.6.83', true)).toBe('reload'));
  it('updated earlier but not reloaded yet: still asks to reload', () => expect(r('0.6.81', '0.6.83', '0.6.83', false)).toBe('reload'));
  it('moved forward but not all the way: the new files still need a reload', () => expect(r('0.6.81', '0.6.82', '0.6.83', true)).toBe('reload'));
  it('nothing newer in the installed branch or source', () => expect(r('0.6.81', '0.6.81', '0.6.83', false)).toBe('behind'));
  it('said it pulled, but the files are still old', () => expect(r('0.6.81', '0.6.81', '0.6.83', true)).toBe('behind'));
  it('really the latest', () => expect(r('0.6.83', '0.6.83', '0.6.83', false)).toBe('latest'));
  it('new commits without a version change still need a reload', () => expect(r('0.6.83', '0.6.83', '0.6.83', true)).toBe('reload'));
  it('does not claim to be up to date when the installed version cannot be read', () => {
    expect(r('0.6.81', '', '0.6.83', true)).toBe('reload');
    expect(r('0.6.81', '', '0.6.83', false)).toBe('unknown');
    expect(r('0.6.83', '', '0.6.83', false)).toBe('latest');
  });
});
