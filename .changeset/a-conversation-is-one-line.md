---
'@aparte/core': minor
---

With `@aparte/core/styles.css` alone, as an app with its own kit loads it, a conversation of the list is one line: its ⋯ no longer falls under its title.

The list's own sheet draws the row and the heading of a group. If your CSS or a test reached them by `.aparte-menu__item` or `.aparte-menu__label`, write `.aparte-conv-item` or `.aparte-conv-group__label`: they no longer wear the menu's classes. On the screen nothing moves with aparté's look.
