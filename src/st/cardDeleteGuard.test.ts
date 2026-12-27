import { describe, expect, it, vi } from 'vitest';
vi.mock('./st', () => ({ ctx: () => ({}), toast: () => {} }));
import { guardCardDeletes } from './cardDeleteGuard';

const A = 'a.png';
/** 假服务器：保存会把文件写出来，和酒馆一样 */
function server() {
  const files = new Set([A, 'b.png']);
  const log: string[] = [];
  const gates: Record<string, Promise<void>> = {};
  const orig = (async (input: string, init: RequestInit) => {
    const what = input.split('/').pop()!;
    const who = init.body instanceof FormData ? String(init.body.get('avatar_url')) : JSON.parse(String(init.body)).avatar_url;
    log.push(`${what} ${who}`);
    await gates[what];
    if (what === 'get' && files.has('down')) return new Response('', { status: 502 });
    if (what === 'get') return new Response('{}', { status: files.has(who) ? 200 : 404 });
    if (what === 'edit') files.add(who);
    if (what === 'delete') { if (files.has('locked')) return new Response('', { status: 400 }); files.delete(who); }
    return new Response('OK');
  }) as unknown as typeof fetch;
  const f = guardCardDeletes(orig, () => ({}), 60);
  const form = (who: string) => { const b = new FormData(); b.set('avatar_url', who); return b; };
  return {
    files, log, gates,
    edit: (who = A) => f('/api/characters/edit', { method: 'POST', body: form(who) }),
    merge: (who = A) => f('/api/characters/merge-attributes', { method: 'POST', body: JSON.stringify({ avatar: who, avatar_url: who }) }),
    del: (who = A) => f('/api/characters/delete', { method: 'POST', body: JSON.stringify({ avatar_url: who }) }),
  };
}
const tick = () => new Promise((r) => setTimeout(r, 5));

describe('guardCardDeletes', () => {
  it('deletes only after a save in progress has finished', async () => {
    const s = server(); let open = () => {};
    s.gates.edit = new Promise((r) => { open = r; });
    const e = s.edit(); await tick(); const d = s.del(); await tick();
    expect(s.log).toEqual(['edit a.png']);
    open(); await Promise.all([e, d]);
    expect(s.files.has(A)).toBe(false);
  });
  it('drops a save that comes during or after the deletion', async () => {
    const s = server(); let open = () => {};
    s.gates.delete = new Promise((r) => { open = r; });
    const d = s.del(); await tick(); const e = s.edit(); await tick(); open();
    await d; expect((await e).ok).toBe(true); await s.edit();
    expect(s.files.has(A)).toBe(false);
    expect(s.log.filter((x) => x.startsWith('edit'))).toEqual([]);
  });
  it('saves again once a card with the same file name is back', async () => {
    const s = server(); await s.del(); s.files.add(A); await s.edit(); await s.edit();
    expect(s.log).toEqual(['delete a.png', 'get a.png', 'edit a.png', 'edit a.png']);
  });
  it('still saves when the deletion failed', async () => {
    const s = server(); s.files.add('locked'); await s.del(); await s.edit();
    expect(s.log).toEqual(['delete a.png', 'get a.png', 'edit a.png']);
  });
  it('does not hold up other cards', async () => {
    const s = server(); s.gates.delete = new Promise(() => {}); void s.del(); await tick();
    await s.edit('b.png');
    expect(s.log).toContain('edit b.png');
  });
  it('does not hold a save forever when the deletion never answers', async () => {
    const s = server(); s.gates.delete = new Promise(() => {}); void s.del();
    expect((await s.edit()).status).toBe(504);
    expect(s.log).toEqual(['delete a.png']);
  });
  it('keeps saves in order after a deletion that failed', async () => {
    const s = server(); s.files.add('locked'); let open = () => {};
    s.gates.get = new Promise((r) => { open = r; });
    const d = s.del(), a = s.edit(); await d; await Promise.resolve(); const m = s.merge(); await tick(); open();
    await Promise.all([a, m]);
    expect(s.log).toEqual(['delete a.png', 'get a.png', 'edit a.png', 'merge-attributes a.png']);
  });
  it('keeps a third save behind the ones still waiting', async () => {
    const s = server(); await s.del(); s.files.add(A); let open = () => {};
    s.gates.edit = new Promise((r) => { open = r; });
    const a = s.edit(), b = s.edit(); await tick(); const c = s.merge(); await tick();
    expect(s.log).toEqual(['delete a.png', 'get a.png', 'edit a.png']);
    open(); await Promise.all([a, b, c]);
    expect(s.log.slice(2)).toEqual(['edit a.png', 'edit a.png', 'merge-attributes a.png']);
  });
  it('keeps order when both start in the same turn', async () => {
    const s = server(); await Promise.all([s.del(), s.edit()]);
    expect(s.files.has(A)).toBe(false);
  });
  it('does not delete while a save never finishes', async () => {
    const s = server(); s.gates.edit = new Promise(() => {}); void s.edit();
    expect((await s.del()).status).toBe(504);
    expect(s.log).toEqual(['edit a.png']);
  });
  it('reports a failed save when the server cannot say whether the card exists', async () => {
    const s = server(); await s.del(); s.files.add('down');
    expect((await s.edit()).ok).toBe(false);
    expect(s.files.has(A)).toBe(false);
  });
  it('waits for a save that is still being checked, in order', async () => {
    const s = server(); await s.del(); s.files.add(A); let open = () => {};
    s.gates.get = new Promise((r) => { open = r; });
    const e = [s.edit(), s.edit()]; await tick(); const d = s.del(); await tick(); open();
    await Promise.all([...e, d]);
    expect(s.log).toEqual(['delete a.png', 'get a.png', 'edit a.png', 'edit a.png', 'delete a.png']);
    expect(s.files.has(A)).toBe(false);
  });
});
