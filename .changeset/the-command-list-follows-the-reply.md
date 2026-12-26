---
'@aparte/plugin-triggers': patch
---

An open list of commands follows the reply: when it ends, `/retry` takes the place of `/stop`. Nothing to change in your code.

The commands were read when the list opened and at each key, so a list opened just before the end of a reply kept offering `/stop`. A command of yours with `enabled` is asked again too. If the person is on the command that leaves, the list waits for their next key: the row they are on never becomes another.
