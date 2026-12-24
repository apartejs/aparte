---
'@aparte/core': patch
'@aparte/react': patch
---

A property given to an element made before its tag is defined, and not in the page yet, reaches the element.

The browser brings such an element up when it enters the page. A list written before that, with `applyElementProps` or a component, stayed on the side and the element drew nothing.
