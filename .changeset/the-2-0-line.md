---
'@aparte/core': major
---

aparté 2.0: read "Upgrading to 2.0" for the few things an app changes.

A page that carries a 1.x widget beside a 2.0 app now holds two page-wide configs, one for each copy: a setting made on one no longer reaches the other. The elements stay shared, and the copy that comes first draws them all: load 2.0 first, or give your chat its config with `attachConfig(chat, config)`, which both versions read.
