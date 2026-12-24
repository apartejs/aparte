---
'@aparte/kit': minor
'@aparte/core': major
---

Load `@aparte/kit/styles.css` in place of `@aparte/core/styles.css`, and install `@aparte/kit`: nothing changes on the page.

aparté's own look, its buttons, fields, menus, dialogs, tabs, tooltips and searchable select, is a package. Its stylesheet is one file that holds core's too, after its own rules, so load that one alone.

`@aparte/core/styles.css` is now the chat for an app with a kit of its own, or with none: the rules of `.aparte-btn`, `.aparte-field`, `.aparte-menu`, `.aparte-dialog`, `.aparte-tabs`, `.aparte-tooltip`, `.aparte-kbd`, `<aparte-select>` and `<aparte-progress-spinner>` are no longer in it, nor are the variables only they read, such as `--aparte-btn-radius`. It weighs 20 KB gzipped, for 26.
