---
'@aparte/core': patch
---

On a server, the image policy reads where an HTML comment ends as a browser does. No code changes.

It matters to a page written on a server with a sanitizer of its own, or none. In a browser the policy already read it so.
