---
'@aparte/core': minor
---

A chat downloads about 3 KB less; there is nothing to change.

Core's private members (`_scrollToBottom`) ship under short names, which no bundler can do for an app. A stack trace, or an error such as `this._y.loadAll is not a function`, shows the short name, and the source maps the package ships give the real one back. Code that read a private member of an element or of the config stops finding it: use the public one.
