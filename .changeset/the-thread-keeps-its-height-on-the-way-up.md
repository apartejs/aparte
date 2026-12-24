---
'@aparte/core': patch
---

**Scrolling back up after sending a message no longer moves the thread by the height of a row of buttons.**

A send takes the row of actions of the reply before it out of the flow. That reply stopped being drawn at the same instant, and a busy browser could keep its old height, 30px too tall, until somebody scrolled up to it: the thread then shrank under the reader, and WebKit, Safari's engine, dropped the rest of the wheel's scroll. The newest three messages are drawn now, instead of two.
