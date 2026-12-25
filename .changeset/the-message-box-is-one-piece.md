---
'@aparte/core': major
'@aparte/kit': major
'@aparte/plugin-model-selector': minor
'@aparte/plugin-approval': minor
---

The message box is one piece: nothing to change, unless a rule of yours styles `.aparte-composer-shell`, `.aparte-composer-row` or `.aparte-thumb`.

No line is drawn inside it, its controls are 32px (44px under a finger) and stand on the edge of the text. `--aparte-composer-control-size` sets them all, as before. A file says its name beside its type, before it is sent and after; a picture keeps its ✕ on its corner. `<aparte-model-selector>`, `<aparte-reasoning-selector>` and `<aparte-approval-mode>` have no frame of their own in the box: remove the `--aparte-select-*` values you had set to make them quiet.

A page with no kit draws core's own buttons (Attach, Copy, the arrows between versions) as glyphs in the row, not as the browser's grey boxes.
