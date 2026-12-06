# Paseo Quote & Side Chat

Select and quote excerpts from agent replies into your next prompt, or branch a context-seeded side chat on a highlighted passage in Paseo.

## Features

- **Floating selection toolbar (Desktop / Web):** Highlight text in any agent chat to reveal theme-matched actions:
  - **Quote:** Inserts the excerpt into the agent's composer as a Markdown blockquote (`> ...`) or XML `<quote>` block and focuses the input ready for your follow-up.
  - **Side chat:** Creates a context-seeded child agent in the same workspace, opens it beside the main chat (or in Explorer), appends an origin card at the top of the side chat with a jump link back to the parent, and prefills the quoted excerpt.
  - **+ Side:** Shown automatically when a side chat for the current parent agent is actively visible, letting you quote additional excerpts into the existing side chat.
  - **To parent:** Shown when selecting text inside a side chat, letting you quote answers back into the parent chat.
- **Compatible with timeline plugins:** Reads DOM selections without registering a timeline transformer, so it coexists with plugins such as `paseo-math` and preserves LaTeX source attributes (`data-paseo-math-tex` and Paseo KaTeX) when selected.
- **Cross-platform support (Desktop, Web, iOS, Android):**
  - **Quote reply** composer control opens a native block picker modal for recent assistant replies (keeping code blocks, display math, lists, and paragraphs intact).
  - **`/aside [question]`** slash command spawns a context-seeded side chat from any agent composer, carrying the active desktop selection if present.
  - **Command Center** actions: **Quote from agent reply** and **Follow up in side chat**.
  - **Workspace header button & composer pills:** Manage active side chats per workspace, jump between parent and side chats, quote the latest side-chat reply back to the parent, or archive finished side chats.
- **Configurable context seeding:** Side chats are new child sessions whose system prompt is seeded with recent turns from the parent agent's timeline (configurable depth and character cap) plus the quoted excerpt.

## Requirements

- Paseo `>=0.19.1` on both the daemon and connected clients
- Plugins enabled (`pluginsEnabled: true` or **Settings > Plugins > Enable plugins**)

## Install from GitHub

```bash
paseo plugin add github:seajupiter/paseo-quote
paseo plugin ls
```

Or paste `github:seajupiter/paseo-quote` into **Settings > Plugins > Plugin source** inside Paseo.

## Settings

Configure preferences in **Settings > Plugins > Quote & Side Chat**:

- **Floating selection toolbar:** Enable or disable the desktop/web selection bar.
- **Quote format:** Markdown blockquote (`> ...`) or XML `<quote>...</quote>`.
- **Prefill quote in side chat composer:** Pre-populate the new side chat composer with the selected excerpt.
- **Side chat placement:** Side split pane (`beside`), Explorer sidebar (`explorer`), or right split of the active pane (`split-right`).
- **Parent context depth & size cap:** Control how many recent parent turns (and up to how many characters) are seeded into the side chat system prompt.
- **Side chat model override:** Optionally specify a `provider/model` for side chats instead of inheriting the parent agent.
- **Side chat system instructions:** Customize the base instructions prepended to every side chat.

## Local Development

```bash
git clone https://github.com/seajupiter/paseo-quote.git
cd paseo-quote
npm ci
npm run typecheck
npm test
npm run check:bundles
```

Install the local checkout into your daemon for live development:

```bash
paseo plugin install /absolute/path/to/paseo-quote
paseo plugin reload paseo-quote
```
