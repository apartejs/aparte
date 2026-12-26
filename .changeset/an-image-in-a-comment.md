---
'@aparte/core': patch
---

Security: rendered on a server, the image policy reads HTML comments as browsers do. Nothing to change in your code.

It concerns replies rendered to HTML with no DOM, with a sanitizer of your own or none. An image could get past the policy (`setImagePolicy`) and load for the reader. With the built-in sanitizer, and in a browser, it was already held.
