---
'@aparte/core': minor
---

`panelRightIcon` joins `@aparte/core/icons`: a panel with its divider on the right, for a button that shows or hides the pane on that side (the end pane of `<aparte-split>` in a left-to-right page).

It is the mirror of `panelLeftIcon` — the same frame, the divider at x = 15 instead of 9 — and is listed in `APARTE_EXTENDED_ICON_GLYPHS` as `panelRight`. Like `panelLeftIcon` it is drawn for a left-to-right page: in a right-to-left one the end pane is on the left, and `panelLeftIcon` is its picture. Like the rest of the extended set it costs nothing to a build that does not import it.
