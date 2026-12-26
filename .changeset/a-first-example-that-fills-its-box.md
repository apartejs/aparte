---
'@aparte/core': patch
'@aparte/react': patch
'@aparte/vue': patch
'@aparte/svelte': patch
'@aparte/angular': patch
---

The first example of each README gives the chat a height, and Angular's loads its stylesheet from `styles.css`. No code changes.

- With no height, the chat grew with its messages and the page scrolled in its place.
- In Angular, a stylesheet imported in a component is built and never linked in the page, so the chat had no look.
