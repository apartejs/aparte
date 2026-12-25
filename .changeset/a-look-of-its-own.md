---
'@aparte/core': major
'@aparte/kit': major
---

The default look changed; `data-aparte-skin="classic"`, with `@aparte/kit/skins/classic.css`, keeps the old one.

A chat that asks for no look of its own is now drawn on lilac, in a brass that reads as text, with one light and four shadows. With `@aparte/kit`, what the person says stands between two parentheses, titles are set in the serif of the reader's machine, and a lamp lights the top of `.aparte-app-shell`. Without it, or with a kit of yours, the person's message is a neutral bubble.

Your own values win as before, and more of them do from `:root`: `--aparte-message-content-bg-user`, `--aparte-conv-item-bg-active` and `--aparte-sidebar-bg` now reach every chat of the page. A bubble you had coloured stays whole, without parentheses. To set our titles in your typeface: `aparte-chat { --aparte-title-family: var(--aparte-font-family) }`.

New settings: `--aparte-line`, `--aparte-tint` and `--aparte-tint-strong` (the ground under the pointer, and of what is chosen), `--aparte-shadow-rest`, `-composer`, `-float` and `-relief`, `--aparte-icon-stroke`, and for the kit's signature `--aparte-title-family`, `--aparte-title-weight`, `--aparte-title-scale`, `--aparte-paren`, `--aparte-paren-width` and `--aparte-lamp`.

Motion takes 160, 280 and 480 ms on one curve; the names of the durations are the same. A message, a step, a menu and a question now come in, unless the reader asked for less motion.
