import { describe, expect, it } from 'vitest';
import { isOfficialRepo, updateResult } from './updateResult';

describe('updateResult', () => {
  const r = (loaded: string, disk: string, latest: string, pulled: boolean) => updateResult({ loaded, disk, latest, pulled });
  it('a normal update asks to reload', () => expect(r('0.6.81', '0.6.83', '0.6.83', true)).toBe('reload'));
  it('updated earlier but not reloaded yet: still asks to reload', () => expect(r('0.6.81', '0.6.83', '0.6.83', false)).toBe('reload'));
  it('nothing newer in the installed branch or source', () => expect(r('0.6.81', '0.6.81', '0.6.83', false)).toBe('behind'));
  it('said it pulled, but the files are still old', () => expect(r('0.6.81', '0.6.81', '0.6.83', true)).toBe('behind'));
  it('really the latest', () => expect(r('0.6.83', '0.6.83', '0.6.83', false)).toBe('latest'));
  it('new commits without a version change still need a reload', () => expect(r('0.6.83', '0.6.83', '0.6.83', true)).toBe('reload'));
  it('goes by what SillyTavern says when a version cannot be read', () => {
    expect(r('0.6.81', '', '0.6.83', true)).toBe('reload');
    expect(r('0.6.81', '', '', false)).toBe('latest');
  });
});

describe('isOfficialRepo', () => {
  it('accepts GitHub, refuses mirrors and forks', () => {
    expect(isOfficialRepo('https://github.com/RebBirdTD/SillyTavern-RedBird-Tools')).toBe(true);
    expect(isOfficialRepo('https://github.com/RebBirdTD/SillyTavern-RedBird-Tools.git')).toBe(true);
    expect(isOfficialRepo('https://mirror.example/https://github.com/RebBirdTD/SillyTavern-RedBird-Tools')).toBe(false);
    expect(isOfficialRepo('https://github.com/someone/SillyTavern-RedBird-Tools')).toBe(false);
  });
});
