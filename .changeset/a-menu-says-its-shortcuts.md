---
'@aparte/core': minor
'@aparte/kit': minor
'@aparte/kit-material': minor
---

A menu entry can show its shortcut: `keys: 'Ctrl+K'` on an entry of `mountMenu`.

- A kit of classes may give the shortcut a class, `menu.keys`. A kit of components reads `entry.keys`; one that does not know it draws the entry as before. The kits to copy show it: copy the file again to have it.
- A tool-line provider that answers with `open` alone adds its Open button to the line another provider writes. It used to take the whole line.
