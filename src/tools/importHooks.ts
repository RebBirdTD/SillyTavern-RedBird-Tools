/**
 * 导入和更新角色卡时，交给 importer.ts 的那些动作（importer 不碰界面和角色档案）。
 * 导入窗口和「恢复角色卡备份」共用。
 */
import { charaFileName, ctx, loaded, settings, setWorldOn, stModule } from '../st/st';
import { normalizeUrl } from '../core/cards';
import { t } from '../i18n/i18n';
import { useStTheme } from '../look/look';
import { cardInfo, ensureFullCharacter, findChar, importCardWorld, setCardTheme, setRecommendedPreset, skipWorldPrompt, updateRecord, worldNames } from './cards/cards';
import { openCard } from './env/autoapply';
import { keepPreset } from './env/setup';
import type { ImportHooks } from './importer';
import { importThScripts } from './scripts/th';
import { updateSource } from './sources';

/**
 * `replacing`：这次要更新的旧卡；`worlds`：它们更新前绑定的世界书（备份时读出来的）。
 * `fallback`：恢复已经删掉的卡时，用备份里的聊天和置顶。
 * 要在更新开始前调用：先记下玩家自己的聊天和置顶。
 */
export async function importHooks(replacing: string[], worlds: Map<string, string>, onProgress?: ImportHooks['onProgress'], fallback?: { chat: string; fav: boolean }): Promise<ImportHooks> {
  const script = replacing.length ? await stModule('/script.js') : null;
  /** 卡里属于玩家自己的：上次打开的聊天、置顶 */
  const ownOf = (avatar: string) => {
    const c = (ctx().characters ?? []).find((x: { avatar: string }) => x.avatar === avatar);
    return c && { added: c.date_added, chat: c.chat as string, fav: c.fav, data: { extensions: { fav: c.data?.extensions?.fav ?? c.fav } } };
  };
  const own = new Map(replacing.map((a) => [a, ownOf(a) ?? (fallback && { added: undefined, chat: fallback.chat, fav: fallback.fav, data: { extensions: { fav: fallback.fav } } })]));
  /** 没能写回去的 */
  const lost = new Set<string>();
  return {
    characterAvatars: () => (ctx().characters ?? []).map((c: { avatar: string }) => c.avatar),
    keepPreset,
    setWorldGlobal: (n) => setWorldOn(n, true),
    openCharacter: async (avatar) => { await openCard(avatar); },
    saveSource: (kind, name, rec) => updateSource(kind, name, { author: rec.author, links: rec.links, notes: rec.notes }),
    saveCardRecord: (avatar, rec) => {
      const ch = (ctx().characters ?? []).find((c: { avatar: string }) => c.avatar === avatar);
      updateRecord(avatar, ch?.name ?? avatar, { ...(rec.links.length ? { links: rec.links } : {}), ...(rec.notes ? { notes: rec.notes } : {}) });
    },
    normalizeUrl,
    bindWorld: async (avatar, world, extra) => {
      const chars = ctx().characters ?? [];
      const chid = chars.findIndex((c: { avatar: string }) => c.avatar === avatar);
      if (chid < 0) return;
      if (!extra && !chars[chid].data?.extensions?.world) { await ctx().writeExtensionField(chid, 'world', world); return; }
      // 卡已经有主世界书：作为附加世界书绑上（酒馆存在 world_info.charLore 里）
      const wi = loaded.worldInfo?.world_info;
      if (!wi) return;
      const file = charaFileName(avatar);
      const lore = (wi.charLore ??= []);
      let e = lore.find((x: { name: string }) => x.name === file);
      if (!e) { e = { name: file, extraBooks: [] }; lore.push(e); }
      if (!e.extraBooks.includes(world)) e.extraBooks.push(world);
      ctx().saveSettingsDebounced();
    },
    useTheme: useStTheme,
    importScript: importThScripts,
    reloadCharacters: () => ctx().getCharacters(),
    onProgress,
    replaceCharacters: async (list) => {
      if (typeof script?.processDroppedFiles !== 'function') throw new Error(t('没找到酒馆的替换角色卡功能'));
      const saved: string[] = await script.processDroppedFiles(list.map((x) => x.file), new Map(list.map((x) => [x.file, x.avatar])));
      // 正在聊的就是其中一张：和酒馆自己替换卡一样，换完重新打开这段聊天。没能写回去时，TT 列表里是新文件的聊天名，用记下的
      const c = ctx();
      const cur = c.groupId ? undefined : c.characters?.[c.characterId];
      const still = () => !ctx().groupId && ctx().characters?.[ctx().characterId]?.avatar === cur?.avatar;
      const chat = cur && list.some((x) => x.avatar === cur.avatar) && (!Array.isArray(saved) || saved.some((a) => a === cur.avatar || `${a}.png` === cur.avatar)) ? (lost.has(cur.avatar) ? own.get(cur.avatar)?.chat : cur.chat) : '';
      // 换卡时的自动导入只在换到另一张卡时跑，正在聊的这张要自己补：没绑世界书、新卡带了一本，就导入
      if (chat && settings().autoImportWorld) {
        await ensureFullCharacter(cur.avatar);
        const w = cardInfo(findChar(cur.avatar)?.char ?? cur).world;
        if (w.embedded && (w.state === 'missing' || w.state === 'unbound')) await importCardWorld(cur.avatar, { quiet: true });
      }
      // 导入世界书要等一会儿，玩家可能已经换到别的卡
      if (!chat || !still()) return;
      // 只重新读一遍，不用 openCharacterChat：它会顺手存一次卡，把新卡自带的世界书换成现在绑着的那本
      if (typeof script.reloadCurrentChat === 'function') {
        const live = ctx().characters[ctx().characterId];
        if (live) live.chat = chat;
        await script.reloadCurrentChat();
      }
      else await script.openCharacterChat?.(chat);
    },
    // 新卡文件会把「上次打开的聊天」换成一段不存在的新聊天、把置顶和绑定的世界书换成卡作者的，这几样是玩家自己的
    keepOwn: async (avatar, send, signal) => {
      // 用现在的；列表已经刷新成新文件（添加日期变了）或找不到这张卡时，用导入前记下的
      const now = ownOf(avatar);
      const was = own.get(avatar);
      const old = now && was && now.added === was.added ? now : was;
      if (!old) return;
      own.set(avatar, old);
      lost.add(avatar);
      const { added: _, chat, ...mine } = old;
      // 新卡文件写的是作者那本，或者没有。绑着的那本已经删掉时，用新卡的
      const world = worlds.get(avatar);
      const extensions = { ...mine.data.extensions, ...(world && worldNames().includes(world) ? { world } : {}) };
      const res = await send('/api/characters/merge-attributes', { method: 'POST', headers: ctx().getRequestHeaders(), body: JSON.stringify({ avatar, ...mine, ...(chat ? { chat } : {}), data: { extensions } }), signal });
      if (!res.ok) throw new Error(String(res.status));
      lost.delete(avatar);
    },
    skipWorldPrompt: settings().autoImportWorld ? skipWorldPrompt : undefined,
    setCardTheme: (avatar, theme) => {
      const ch = (ctx().characters ?? []).find((c: { avatar: string }) => c.avatar === avatar);
      setCardTheme(avatar, ch?.name ?? avatar, theme);
    },
    setCardPreset: (avatar, preset) => {
      const ch = (ctx().characters ?? []).find((c: { avatar: string }) => c.avatar === avatar);
      setRecommendedPreset(avatar, ch?.name ?? avatar, preset);
    },
  };
}
