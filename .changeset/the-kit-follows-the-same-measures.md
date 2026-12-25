---
'@aparte/core': major
'@aparte/kit': major
---

Dialogs, menus, fields, tabs, tags, cards and avatars have new measures. An avatar is round (`--aparte-avatar-radius-ratio: 0.28` brings the old corner back), a menu's labels are no longer in capitals, and the switch is 34 by 20px (`--aparte-switch-width`, `--aparte-switch-height`).

What is chosen is said one way everywhere. In a menu or a list of options it is a check; a row that stays marked is a wash of the text's ink, no longer of the brand. A button that links to the page being read shows it, with `aria-current`, alone or in a group.

New: a card that is one link or one button (`<a class="aparte-card">`) has its hover and its focus, `data-tone` tints an avatar, and a zone that scrolls and takes the focus draws its ring inside. Rules you wrote for those can go.
