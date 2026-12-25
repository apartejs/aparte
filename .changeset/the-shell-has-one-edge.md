---
'@aparte/core': major
'@aparte/kit': major
---

A chat in an `<aparte-launcher>` is now a small chat: its text is 14px, with less room around it. To keep the size you had, set `--aparte-content-font-size: var(--aparte-font-size-base)` on the chat.

The mark, the search, the dates, the conversations and the foot of a sidebar start on one edge. The open conversation keeps its ground under the pointer. The launcher's button is 48px, open or closed, and a launcher you position in a frame of your own stays inside it. The context gauge's ring fills as much as it says: at 41 % it was drawn at 67.

Four rules you may have written can go: `flex: 1; min-height: 0; height: auto` on a chat under a bar, which now takes what is left; the media query that hid your `data-aparte-split-pane` buttons while both panes show; the height you had kept for an `<aparte-chat-status>` under the thread; and the `max-block-size` of a launcher in a frame.
