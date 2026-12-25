---
'@aparte/plugin-cards': major
'@aparte/core': minor
---

The cards take the chat's look: its text sizes, corners, shadows and motions, with more room inside. Nothing in your code changes. A sheet of your own that styled a card's parts (`.aparte-product__…`) should be read again next to the new drawing.

The colours of a kind of place (`--aparte-place-kind-*`) and of a link with no picture (`--aparte-link-preview-hue-*`) are now those the charts draw their series in; the stars and the sun share one amber. `--aparte-product-tile-size` and `--aparte-items-tile-size` are now the least width of a tile: a row shows three when it can.

- The buttons under a row of tiles start on the tiles' edge.
- A card's switch is the kit's `aparte-switch`, an `<input type="checkbox" role="switch">` where it was a button: read `checked`, not `aria-checked`.
- The seal of an order and the line of a figure draw themselves in the last message only. The dot of an open place is still.
- Every glyph has the line of core's own.

New in core: `.aparte-on-photo` writes a line at the foot of a picture, `.aparte-on-photo--tag` a label in its corner, and `--aparte-photo-bg` is the ground of a picture that has none.
