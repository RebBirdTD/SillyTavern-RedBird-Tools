# RedBird Toolbox

[中文](README.md) · [Website](https://rebbirdtd.github.io/redbird-tools-site/en/) · [Changelog](CHANGELOG.en.md)

RedBird Toolbox is a SillyTavern extension. It helps you see what each character uses and what the AI is actually sent, while you play.

![RedBird Toolbox home page on desktop and phone](https://rebbirdtd.github.io/redbird-tools-site/img/readme/en/overview-0.7.35.webp)

With it you can:

- Check that a character's lorebooks, preset, regex and scripts are ready before you play.
- See exactly what each turn sent to the AI, where each part came from, and what it cost.
- Watch MVU variables: current values, which message changed them, and which prompts use them.
- Give a character its own preset, model, persona and theme. They switch in when you open the character and switch back when you leave.
- Keep the creator, source links, version and notes next to each character, preset, lorebook and theme.
- Edit presets, lorebooks, personas, regex and extensions in one consistent set of panels, and switch back to SillyTavern's own panels at any time.
- Turn on the Three-column layout and the RedBird theme for a tidier everyday setup, on desktop and phone.

The Chinese README is the full reference. This page covers the main features.

## Install

1. In SillyTavern, open **Extensions › Install extension**.
2. Paste `https://github.com/RebBirdTD/SillyTavern-RedBird-Tools`, then install.
3. If SillyTavern asks “Install a third-party extension?”, select **Yes, install it**. Then reload the page.
4. Open the toolbox from the magic wand menu next to the message box, or type `/rbt`.

After the first install, RedBird asks once whether to turn on the Three-column layout. If you choose **Not now**, SillyTavern keeps its own layout. To turn it on later, click the magic wand, then **Open RedBird three-column layout**. You can also turn it on in **Extensions › RedBird Toolbox**, or type `/rbt shell`.

### Requirements

- Built and tested on SillyTavern 1.20. It also works on 1.19. Older versions are not tested.
- Per-turn costs and model switching need Chat Completion.
- JS-Slash-Runner is recommended. MVU variable cards need it.

### Language

The toolbox shows English when SillyTavern is set to any language other than Chinese. To choose one yourself, go to **Extensions › RedBird Toolbox › More settings › Language** and pick **Same as SillyTavern**, **中文** or **English**. The setting is saved on this device. The page reloads after you change it.

### Updates

About 15 seconds after the page loads, the toolbox checks GitHub for a new version. It only reads `manifest.json` and sends nothing about your chats or settings. When there is an update, you see an **Update** button in the left column and in the extension settings, and a notice at most once a day.

## Where things are

**Chat Toolbox** is about the open chat and its character. **Global Toolbox** manages everything installed in SillyTavern.

| Tool | Use it to | Where |
|---|---|---|
| **Character Profile** | See what this character uses and what is missing, and change it | Chat Toolbox › Profile |
| **Costs** | See each turn's cost, input, reply time and what was sent, plus totals for the chat | Chat Toolbox › Costs |
| **Variables** | See MVU variable values and how they changed | Chat Toolbox › Variables |
| **Global Toolbox** | Manage characters, presets, models, personas, lorebooks, regex, scripts, extensions, themes and backups | Left column (Three-column layout), or Extensions › RedBird Toolbox |

### `/rbt` commands

| Command | Opens |
|---|---|
| `/rbt` | The toolbox |
| `/rbt card` | Character Profile |
| `/rbt flow` | Costs |
| `/rbt vars` | Variables |
| `/rbt table` | Global Toolbox › Characters |
| `/rbt presets` / `worlds` / `regex` / `scripts` / `plugins` | The matching Global Toolbox tab |
| `/rbt backup` | Global Toolbox › Backup |
| `/rbt shell` | Turns the Three-column layout on or off |

## Import

Click **Import** in the left column (on phones, also next to **New** on the home page). Drop in or choose any mix of files. The toolbox recognizes character cards, presets, lorebooks, regex, themes and JS-Slash-Runner scripts, and lists them in one window.

- If a PNG and a JSON are the same character, only the PNG is imported.
- A lorebook that is already inside the card is skipped. Other lorebooks can be linked to the character.
- A preset or theme imported with a character can be linked to that character.
- You can add the creator, links and notes before importing. They are saved with each item.
- If SillyTavern already has a character with the same name, **Update the existing card** is checked. Chats, tags, favorites and the linked lorebook are kept. Updating replaces the rest of the card, including edits you made in SillyTavern. Clear the checkbox to import it as a separate card. If several cards share the name, check which one will be updated.
- If the new version has a different name, choose **Update an existing card** and pick the character. Or open the character's **⋯** menu on the home page and choose **Update card**.
- The old card is backed up before every update. Restore it in **Global Toolbox › Backup › Character card backups**. The latest 3 are kept per character.

Use **Import character from link** at the bottom of the window to import from a URL.

## Character Profile

Open **Chat Toolbox › Profile** to see and change everything this character uses: lorebooks, preset, model, persona, regex, scripts, extensions, theme and background.

![Two characters, each with its own preset, model, persona and theme](https://rebbirdtd.github.io/redbird-tools-site/img/readme/en/per-character.webp)

### Global and This character only

Each setting is either **Global** or **This character only**:

- **Global**: used by every character. Changes made in SillyTavern's own panels (AI Response Configuration, API Connections, Persona Management, World Info, Regex, User Settings) are always global.
- **This character only**: pick a value in Character Profile and it is saved for this character. It switches in every time you open the character, and switches back to the global value when you leave. In the toolbox this is called linking: a preset, persona or theme is *linked* to a character.

Labels next to each setting:

| Label | Meaning |
|---|---|
| **Global** | Used by every character |
| **This character only** (with the character's avatar) | Used only by this character |
| **This chat only** | Used only by this chat, such as a locked persona or background |
| **This preset only** | Used whenever this preset is in use, such as a preset model |

To go back to the global value for one setting, choose **Global** in its menu. To clear them all, use **Reset all to global** at the bottom of the page. You can undo it from the notice.

### What's on the page

- **Needs attention** appears only when something is wrong, with a button to fix it, such as importing the card's lorebook, allowing the card's scripts to run, or turning on a required extension.
- **Lorebook** groups books by where they come from: from the card, linked to this character, global, this chat, and your persona. Each book shows how many entries are on, such as "28 / 30 entries on". If the lorebook inside the card differs from the current one, you can replace the current one with the card's version or update the card.
- **Preset and model**: open the **Model** row to pick a model. **Use global** means this character has no model of its own. If a model isn't listed, enter its name in the search box. With more than one saved API, an **API** row above the list lets you choose a different one, and its models are listed without connecting to it. If you link only a model, the API follows the global one. When this character has no model of its own, the preset's model is used, then the global model.
- **Persona** uses SillyTavern's own persona links. You can also lock a persona to this chat only.
- **Regex**, **Scripts** and **Extensions** show what the card brings and whether it is allowed to run.
- **Theme and Background**: pick a theme for this character, and a background for this chat only. **Use avatar** sets the character's avatar as the background.
- **Creator notes and links** keeps source links, release posts and your own notes next to the character.

## Accidental touches

Both options are under **Extensions › RedBird Toolbox › Accidental touches** and are off by default.

**Prevent accidental send and stop**: two actions then need a second tap within 3 seconds: sending with an empty box when the last message isn't yours, and stopping a reply. With text or an attachment, one tap sends as usual; Enter and Esc work as before.

**Turn off swipe to switch replies**: on phones, swiping left or right in the chat no longer switches or rerolls replies. The arrows still work. This is SillyTavern's own **Gestures** setting: checking it here turns Gestures off, and a change in either place shows in both.

## Collapse reasoning at the start of replies

Many presets make the AI write its reasoning first, for example `<thinking>…</thinking>`. The toolbox folds it into a collapsed **Reasoning** box, even while the reply is streaming, and stops sending old reasoning back to the AI. The message itself is not changed. Turn it off, or edit the **Reasoning tags**, in **Extensions › RedBird Toolbox › More settings**.

## Costs

Open **Chat Toolbox › Costs**. Click a message's time or cost in the chat to jump to that turn.

![Costs: tokens by part, cost per turn and the text that was sent](https://rebbirdtd.github.io/redbird-tools-site/img/readme/en/costs.webp)

- **This turn**: the cost, split into input and reply; how much of the context was used; how long the reply took; and **View input details**, which lists everything sent, with tokens for each. **By source** gives each lorebook, extension, preset, card and persona its own row, largest first; **Send order** lists everything in the order it was sent. Open a row to see the exact text. Click the text to copy it, or use the link below it to open where it came from. Lorebook entries show whether they are constant or triggered, and by which keywords. A line shows where caching stopped.
- When something needs attention, a notice at the top explains it, such as a reply cut off by Max Response Length, or input that missed the cache.
- **Preview next turn** builds what the next turn will send without sending anything. It costs nothing. If a preset contains macros that change variables, such as `{{incvar}}`, they still run, so those variables change.
- **Chat overview**: total cost for this chat, average reply time, and your OpenRouter balance. **View stats by message** shows a bar per message.
- **Chat display**: choose what shows under each message (message number, reply time, tokens, cost) and the status line under the latest message.

## Variables

Open **Chat Toolbox › Variables** to see MVU variables. Pick a message to see the values as of that message, see which message changed each variable, and which prompts use it.

## Global Toolbox

Tabs for **Characters**, **API**, **Presets**, **Personas**, **Lorebooks**, **Regex**, **Scripts**, **Extensions**, **Themes** and **Backup**.

- **Characters** is one table of every character and its own settings. Sort by **Custom settings first** to see which characters have them.
- **Presets**: the global preset is at the top. Click it to open it, or use **Switch** to choose another. The **Preset library** below has search, **With characters** and **No characters** filters, and **+ New** to create or import presets (Chat Completion only).
- **Lorebooks**: each global lorebook has a pencil to open it and a ✕ to remove it from the global list. The ✕ doesn't delete the book, characters linked to it keep using it, and you can undo from the notice. **Add global lorebook** opens a searchable list where you can tick several books in a row.
- **Personas**, **Regex** and **Extensions** open the same editors as the panels in the left column.
- Presets, lorebooks and themes can go into folders. **Manage** selects several items at once.
- Deleting a preset, lorebook, theme or global regex makes a backup first, and you can undo from the notice.

## Panels

In the Three-column layout, the shortcuts in the left column open RedBird versions of SillyTavern's panels. They edit the same data. Drag the edge of the left column, or the line between a panel's list and its details, to change the width; double-click it to reset. Use **⇄ Classic UI** beside a panel's title to switch to SillyTavern's own panel, and **⇄ RedBird UI** to come back. Each panel remembers your choice.

- **Preset** (Chat Completion only): **Prompts**, **Regex**, **Scripts** and **Model & characters** in one place. Search and filter prompts, edit them in the list, put them in groups, and turn a whole group on or off. Items filled from a lorebook, character card, persona or the chat have an icon or avatar; open one to see the text that goes to the AI. Changes affect the chat right away. Click **Save** to write them to the preset file.
- **Extensions**: two tabs, **Extensions** and **Regex**. Turn extensions on or off, update them, open their settings, and keep notes. Regexes are listed in three sections: global, current preset and current card. For each one, choose where it applies, try it on sample text, and move it between global, a preset and a character card. To see which regexes changed a message, open the message's **⋯ › More › View regex changes**.
- **Lorebook**: opens the current character's lorebook the first time you open the panel in a chat. Search, sort and filter entries, change an entry's trigger from the list, and edit several entries at once with **Manage**. With **Custom** sort, **Manage** also lets you drag entries into the order SillyTavern's own editor shows. **Global settings** covers scan depth, budget and recursion for every chat.
- **Persona**: your personas on the left, the selected one on the right. Group personas in folders with **New › New folder**. Edit the name and description in place, then choose where it is used: locked to this chat, linked to characters, or global. When more than one applies, the order is chat, then character, then global.
- **API**: the global API and its default model are at the top, and your saved APIs are below. Open one to edit it, link it to characters or presets, or press **Set as global API** to switch. They are SillyTavern's own Connection Profiles. Official URLs are filled in for OpenAI, Claude, Gemini and others, and you can change them. If a new API doesn't connect, your chat keeps using the previous one. The same page is in **Global Toolbox › API**.
- **Settings** and **Background** keep SillyTavern's own controls, arranged in blocks.

## Themes

The **RedBird theme** is made for the Three-column layout and phones: nothing out of place, no background blur, smoother typing and scrolling. In **Global Toolbox › Themes** you can choose dark, light or eye-care and change the accent color, dialogue color and **Reading width** (desktop only). To pick your own accent or dialogue color, click the rainbow dot at the end of the row. A color that would be hard to read is made lighter or darker automatically. **Dialogue glow** makes quoted speech glow on dark chats. **Chat font** changes the font of message text and names: upload your own font file (TTF, OTF, WOFF or WOFF2) or use a Google font. If you use a background image with it, **Background overlay** sets what goes on top of it: **Auto** darkens it so the text stays readable, **Original** shows it as is, and **Custom** lets you pick a color and opacity. The text turns light or dark to match. When you turn the RedBird theme on, any custom CSS in SillyTavern is turned off but kept, and it comes back when you turn the theme off. To add your own tweaks to the RedBird theme, tick **Custom CSS** again in User Settings. On SillyTavern versions before 1.20, the toolbox asks first, because custom CSS and display settings that aren't saved in a theme would be lost.

Themes made by others still work. They are designed for the Classic UI, so some parts may look off in the Three-column layout.

![Dark, light and warm themes](https://rebbirdtd.github.io/redbird-tools-site/img/readme/en/themes.webp)

## Three-column layout

![Lorebook, preset and persona editors](https://rebbirdtd.github.io/redbird-tools-site/img/readme/en/editors.webp)

- **Left column**: **Import**, **Global Toolbox**, shortcuts to the panels, and a list of your chats. The list's title shows the current view. Use the sort button next to the search box to change it: **Recent chats and new cards** (the default, which also lists newly added cards you haven't chatted with), **Recent chats**, **Characters by last chat**, or **Recently added characters**.
- **Middle**: the chat, with the Chat History name and status in the top bar. Older messages load as you scroll up. (With Chat DOM Virtualization on in TauriTavern, TauriTavern shows them itself.) Buttons beside the chat jump to the previous or next message, the top or the latest message.
- **Right**: Chat Toolbox.
- **Home**: browse your characters, with filters, sort and bulk actions. The search box finds characters, your 200 most recent chats (by character, chat name and last message), lorebooks, presets, regexes, scripts, personas, themes and extensions. Each result says where it is and opens the right page. In the list view, tap a card's tags to show all of them. When you come back from a chat, Home keeps your filter and scroll position.
- **Character folders**: a folder is a SillyTavern tag, so a character can be in several folders. Click **New › New folder** to create one, or turn an existing tag into a folder. Folders appear in one row above the characters; click **All** to see and search them all. In a folder's **⋯** menu, you can rename it, show its characters only in the folder, or turn it back into a tag. Creating a folder also turns on SillyTavern's **Tags as Folders** option.
- On phones, the columns become full-screen pages, and most menus open from the bottom. A message's menu opens next to its ⋯ button.

To find something in a long chat, click ☰ next to the message box, then **Find in chat**. Type a message number to go there, or type text to list the messages that contain it. The window doesn't load the messages in between, so it opens right away. Select a message to copy it or to open it in the chat.

In the three-column layout you can arrange three menus: the ☰ and magic wand menus next to the message box, and the **⋯** menu on each message. Open one and click **Customize chat menu**, **Customize magic wand menu** or **Customize message menu**. Drag the six dots to reorder, group items, or move the ones you rarely use into **More**. Click the eye to hide an item; click it again to show it in the same place. Items added by extensions have a puzzle icon; the window names the extension when it can be identified. **Reset to default** clears your changes.

To use SillyTavern's own menus instead, open **Extensions › RedBird Toolbox › More settings** and clear **RedBird menus**. This changes the wand, ☰ and message ⋯ menus together. The change applies right away, and your arrangement is kept for when you check the box again. These options appear only in the Three-column layout.

To go back to SillyTavern's own layout, turn off **Three-column layout** in the extension settings. To come back, click the magic wand next to the message box, then **Open RedBird three-column layout**.

## Data and backups

The toolbox saves its data in two places: `extension_settings.redbird_tools` in SillyTavern's `settings.json`, and `data/<user>/user/files/redbird-tools.json`. To export a copy, use **Global Toolbox › Backup**. The export holds only the toolbox's own data, not your characters or chats.

Before deleting a preset, lorebook, theme or global regex, the toolbox backs it up to `data/<user>/user/files`. You can undo for 15 seconds from the notice.

If SillyTavern fails to load a chat (for example, a dropped connection on a phone), it can save the chat back with only the greeting. The toolbox blocks that save and asks you to reload the page, so the chat history stays as it was.

To report a problem, click **Troubleshooting** in the title bar of Global Toolbox or Chat Toolbox. It lists versions, active regex, scripts, extensions and theme, layout problems and recent errors, ready to copy or save. It contains no chat content, persona descriptions or keys. The **Chat diagnostics file** at the bottom of that window does contain chat content, so send it only when the developer asks for it.

## License

[GNU AGPL-3.0](LICENSE), the same as SillyTavern. Issues and pull requests are welcome.
