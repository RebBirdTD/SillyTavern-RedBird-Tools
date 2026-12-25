import { describe, expect, it } from 'vitest';
import { mergeBranches } from './branches';

const b = (name: string, label = 'x', current = false, commit = 'abc1234') => ({ name, label, current, commit });

describe('mergeBranches', () => {
  it('lists a branch once, keeps the local copy, and reads how far behind it is', () => {
    const r = mergeBranches([b('claude/x', '[behind 4] Wand menu', true, '88392a2'), b('main', '[ahead 1, behind 2] Release'), b('origin/claude/x', 'Newest'), b('origin/main', 'Release 2'), b('origin/feat', 'Feature')]);
    expect(r.map((x) => [x.name, x.title, x.behind, x.note, x.current])).toEqual([
      ['claude/x', 'claude/x', 4, 'Wand menu', true], ['origin/feat', 'feat', 0, 'Feature', false], ['main', 'main', 2, 'Release', false],
    ]);
  });
  it('leaves out HEAD and a detached checkout', () => {
    expect(mergeBranches([b('abc1234', 'x', true), b('(HEAD', 'x', true), b('origin/HEAD', '-> origin/main'), b('remotes/origin/main', 'm')]).map((x) => x.name)).toEqual(['origin/main']);
  });
  it('keeps a commit title that starts with a bracket', () => {
    expect(mergeBranches([b('main', '[Fix] typo')])[0]).toMatchObject({ note: '[Fix] typo', behind: 0 });
    expect(mergeBranches([b('origin/x', '[behind 3] title')])[0]).toMatchObject({ note: '[behind 3] title', behind: 0 });
  });
});
