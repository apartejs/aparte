---
'@aparte/core': major
'@aparte/kit': major
'@aparte/plugin-triggers': minor
---

A button keeps 12px on each side of its label, a small one 8px, a field 12px: a bar you had filled to the edge may wrap.

To keep the old measures, set `--aparte-btn-padding`, `--aparte-btn-padding-sm`, `--aparte-btn-padding-lg` and the three `--aparte-field-padding` on the chat, or wear `data-aparte-skin="classic"`.

Every glyph is drawn with one stroke of 1.5px, `--aparte-icon-stroke`, in three sizes: 14px in a line of text, 16 in a button, 18 for Send and Stop. They follow the reader's browser, no longer `--aparte-font-scale`. Send is an arrow, the open launcher shows a chevron, a tool that failed no longer wears the mark of one that was declined, and archive is drawn again. `setIconProvider({ send: () => '<svg …>' })` puts yours back. Two new names: `subagent` and `newChat`.

In a group of buttons, the chosen one is raised out of a hollow track, as in `aparte-segmented`, instead of painted in your brand. A folded block (reasoning, a step, an accordion) opens in height, at once for a reader who asked for less motion.

Without a UI kit, the browser's own buttons, menus and fields read the chat's radius, sizes and colours: `--aparte-radius-unit: 0` squares them too.
