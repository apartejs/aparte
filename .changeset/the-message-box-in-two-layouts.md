---
'@aparte/core': major
'@aparte/react': major
'@aparte/vue': major
'@aparte/svelte': major
'@aparte/angular': major
---

A chat with a `toolbar` now draws the text over one row: Attach, your toolbar, Send. `composerLayout="inline"` puts it on the text's line; in Angular, write `composerLayout="stacked"` to have the row.

`composerLayout` (`composer-layout` on `<aparte-chat>`) takes `inline`, `stacked`, `under` (the toolbar under the box) or `dock` (from side to side, no frame), and can change while somebody types: the text, the files and the focus stay. Tab goes through the parts in the order they are read. A composer you wrote yourself is laid out by its markup: put `<aparte-composer-input>` before `.aparte-composer-row` for the text over the row.

A question or an approval takes the whole box, wherever the model picker is. What you pass to `aboveComposer` stands on the edges of the message box: remove a margin or a width you had given it for that.
