Quote & Side Chat lets you quote parts of an agent reply into your next prompt or open a context-seeded side chat on the selected excerpt.

## How it works

On desktop and web, highlighting text inside any agent chat shows a floating toolbar with actions to quote into the prompt, open a new side chat, quote into an already open side chat, or quote back to the parent chat. The plugin reads DOM selection without replacing Paseo's timeline renderer, so it works alongside timeline plugins such as math renderers and preserves LaTeX source attributes when present.

On every platform, including iOS and Android, you can open the Quote & Side Chat picker from the composer toolbar or the Command Center to tap paragraphs, code blocks, or math blocks from recent assistant replies, edit the excerpt, and quote it or launch a side chat. You can also run `/aside [question]` in any agent composer.

Each side chat is created as a child agent in the same workspace. The daemon handler reads recent turns from the parent agent timeline, seeds them along with the quoted excerpt into the side chat system prompt, and appends an origin card at the top of the side chat with a jump link back to the parent chat.

## Setup

Requires Paseo 0.19.1 or later. No external accounts, tokens, or extra tools are required.

## Settings and limits

Configure preferences in Settings > Plugins > Quote & Side Chat:

- Floating selection toolbar toggle for desktop and web.
- Quote format: Markdown blockquote or XML `<quote>` block.
- Side chat placement: side split pane, Explorer sidebar, or right split of the active pane.
- Parent context depth and character cap injected into the side chat system prompt.
- Optional `provider/model` override for side chats (defaults to inheriting the parent agent).
- Option to prefill the quoted excerpt in the new side chat composer.

Side chats are new child sessions seeded with parent conversation text rather than provider-level KV-cache session forks. Inline text-selection toolbars are available on desktop and web only; mobile uses the composer quote picker and `/aside`. All data stays local between the Paseo app and your Paseo daemon.
