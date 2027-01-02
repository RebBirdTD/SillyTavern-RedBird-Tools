# Changelog

What's new, changed and fixed in each version, newest first. English entries start at 0.7.36. For earlier versions, see the [Chinese changelog](CHANGELOG.md). For the main features, see [README.en.md](README.en.md).

## 0.7.40 — 2027-01-02

**Left column › API, and Global Toolbox › API**

- New: RedBird's API page, the same page from both places. Save several APIs, name them, and press **Set as global API** to switch. It uses SillyTavern's own Connection Profiles, so everything you saved before is there.
- Characters and presets can now be linked to an API. The API and model switch together when you open the character or choose the preset, and the global API returns when you leave. Models you linked before keep working. You can also link only a model and let the API follow the global one.
- When you choose a different API, its models are listed without connecting to it first. Your current chat's connection doesn't change.
- The first time, choose which kind of API you have, then enter the URL and key. Once connected, you can chat. Official URLs for OpenAI, Claude, Gemini and others are already filled in, and you can change them.
- If a new API doesn't connect, your chat keeps using the previous one. What you entered stays, so you can correct it.
- When you change to a different server's URL, you choose its key again. The old key isn't sent there.
- If an API's key was deleted, RedBird doesn't switch to it. Use **Switch and edit** to choose another key.
- If no model list comes back, you're asked whether to use the API anyway: some APIs don't provide one, or the URL or key may be wrong.
- To use SillyTavern's own panel, press **Classic UI** in the title bar.

**Global Toolbox › Character page**

- The top line shows where you came from and which card you're viewing, such as “API / Luna”. It stays in place as you scroll; select the first part to go back.

**Updating a character card**

- Updating a very large card (tens of MB) now uses about half the memory, which is safer on phones. The backup made before the update is still complete and can be restored.

**Global Toolbox on phones**

- An arrow at the right of the tab bar shows all tabs at once, so you don't need to scroll sideways.

**Menus that open from the bottom on phones**

- Fixed: tapping outside a menu only closes it. Before, the same tap could also open the card or button behind it.
- Long menus now scroll on small screens and in landscape, so you can reach every item.
- The page behind is darker, so the menu stands out, and blue text is easier to read.
- In Global lorebook settings, **Add** and ✕ are larger and easier to tap.

**User Settings in Luker**

- Fixed: the search icon no longer covers the text, buttons wrap when they don't fit, and you can scroll to the last category tab. On desktop, the content scrolls all the way down.

**RedBird look**

- Fixed: custom CSS that's turned off now stays off while you use the RedBird look, even if another extension writes it back to the page. Before, titles and text fields could take that theme's colors and become hard to read.

**Regex, Extensions, Presets, Lorebooks, Personas, and the lists in the Global Toolbox**

- Fixed: the search box, buttons and filters at the top now stay in place when you switch filters, such as “Global”, “Current preset” and “Current card”. Before, they moved sideways a little when the list became longer or shorter.
- In narrow columns on desktop, filters that don't fit now wrap to a second line, so you can see all of them without scrolling sideways.

## 0.7.39 — 2027-01-01

**Message menu › View regex changes**

- You can now open and edit every regex listed under “Regexes that changed nothing here”. Before, you could see that a regex was off but couldn't open it, and “Open the Regex panel” showed only the enabled ones first, so it was missing there too.
- The note “Same as “…” above, and changed the text again” is now grey instead of orange. It tells you what happened; it doesn't mean something is wrong.

**Global Toolbox › Characters**

- Fixed: the line under the Model column now shows the model that characters without their own settings really use. When the global preset has its own model, it says “Global preset: X”. Before, it always showed the global model, even when the preset's model was the one in use.

**Chat Toolbox › Character profile (changing presets)**

- Fixed: when you give the character you're chatting with a preset that has no linked model, the global model comes back. Before, the previous preset's model stayed in use.
- Fixed: when a character's linked preset has been deleted, the model shown here is the one the chat will really use.

**Preset › Prompts**

- A group that is turned off now shows “0/26” and “Restores 2”, so the groups add up to the “On” count at the top. Before, it still said “2/26”, as if it hadn't been turned off.
- When you edit a preset with no chat open, the bar at the bottom says “Applies when you chat”. Before, it said “Active in chat” there too.

**Extensions · Regex**

- For regexes with an empty replacement, the list now says what happens: “Hidden” or “Not sent to the AI”. Only the ones that change the saved text say “Delete”. Before, all of them said “Delete”, as if the original text was gone.

**Global Toolbox on phones**

- When the selected tab is at the edge of the row, part of the next tab stays visible, so you can see there are more.

**Chat Toolbox › Profile**

- Next to “Global” in Lorebooks and Regexes, “Shared by all characters” is now “Switches affect this character only”. Before, it looked as if turning one off would turn it off for every character.
- Next to “Global” in Scripts, it now says “Switches affect all characters”, because turning off a global script turns it off for everyone.

## 0.7.38 — 2026-12-31

**Menus**

- Fixed: With the dark RedBird theme, pointing at a menu item barely changed its background, or made it darker, so you couldn't tell which item you were on. The item now gets lighter.

**Extensions and Regex panels**

- Changed: Each row in the extension list now has its own background, like the regex list, so rows are easier to tell apart.
- Changed: In the extension and regex lists, the row you have open now stands out much more.

**Lorebook panel**

- Changed: When no lorebook is open, the page shows the red bird instead of the old icon, has less explanatory text, and its buttons match the other panels.

**Global Toolbox**

- Fixed: When Tavern Helper isn't installed, the link to it on the Scripts page used the orange dialogue colour. It now matches other links.

**All panels**

- Changed: Heading sizes, small text sizes, corners and backgrounds now follow one set of values. They used to differ slightly between panels.

## 0.7.37 — 2026-12-31

**Home**

- New: The search box on Home used to find only characters. It now also finds chats, lorebooks, presets, regexes, scripts, personas, themes and extensions. Each result says where it is and opens the right page. Chats are matched by character, chat name and last message, among your 200 most recent chats and the pinned ones.

**Three-column layout on desktop**

- Fixed: When you clicked an avatar in the chat, the left column covered the enlarged picture. The picture now opens beside the left column, on top of the chat, and moves with the column when you resize or collapse it.
- Fixed: The character image gallery (`/show-gallery`) was squeezed into a narrow strip in the bottom-left corner. The gallery, and any picture you open from it, now has a normal width.

**Personas**

- Fixed: In the Persona panel, the menu under "New" was partly covered by the content on the right. The menu now lines up with the right edge of the button, so all of it is visible.

## 0.7.36 — 2026-12-31

**Message ⋯, ☰ and magic wand menus**

- New: "View regex changes", under "More" in a message's ⋯ menu. If you write cards or presets, use it to see which regexes changed the message, in order, both as displayed and as sent to the AI, with the text before and after each replacement. Regexes that changed nothing are listed with the reason. A link at the bottom opens the Regex panel, showing only enabled regexes.
- Fixed: The puzzle icons, counts and arrows at the right end of each row now line up.

**Extensions and Regex panel**

- Changed: "All" used to be one long list that didn't show where each regex came from. It now has three groups: global, current preset and current card. Each group shows how many regexes are on. Groups start collapsed; click a title to expand one.
- Changed: The "Preset" and "Card" filters are now "Current preset" and "Current card", and the card filter shows its avatar. In the row that allows regexes to run, the preset or card name is now in a tag, so it no longer reads like part of the interface text. If no card is open, the panel says so.
- New: An "Enabled" filter that lists only enabled regexes.
- Changed: As you scroll, the title of the group you're in stays at the top of the list. Click it to collapse the group without scrolling back.
- Changed: The list on the left now has the same background as the panel, so its items are easier to see.

**Three-column layout on desktop**

- New: Drag the right edge of the left column to resize it. The Chat Toolbox could already be resized. You can now double-click either edge to reset its width, and both leave room for the chat in the middle.
- New: In Extensions, Regex, Personas and the Global Toolbox, drag the divider between the list and the details to resize the list.

**Lorebooks**

- Changed: When an expanded entry is long, its title stays at the top, so you can collapse the entry or turn it on or off from anywhere in it.

**Chat Toolbox and other panels**

- Fixed: Some cards and extensions put a phone interface in the chat. Opening one made titles in the Chat Toolbox, such as "Preset", "Regex" and "Extensions", overlap, and moved "More settings" and "Try it" out of place in regex details. These no longer change.
