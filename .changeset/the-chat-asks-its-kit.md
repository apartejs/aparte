---
'@aparte/core': major
'@aparte/plugin-model-selector': minor
---

A test or a stylesheet that reaches inside a conversation's delete question, or reads `data-copied`, needs a change; an app does not.

The buttons under a message, Send and Stop, a conversation's menu, its name while it is renamed, the question before it is deleted and the list of models are now drawn by the page's kit. With aparté's look, they are where they were.

- **Deleting a conversation asks in a small window**, an `alertdialog` with the focus on "Cancel", where the question used to take the place of the row's menu. In a test, look for it by its role.
- **`data-copied` and `data-submitted` are gone.** A copied message says so in the button's name, and a thumb that was given is `aria-pressed`. "Copy" is absent, no longer hidden, on a message with nothing to copy.
- **A row's `⋯` and the right click open the same menu**, and "Move to…" is a submenu whose entries are named after their group: `data-menu-action="move-to:<key>"`.
- **An action can open a menu**: `registerAction({ …, menu: actionMenu({ entries, onAct }) })`. `onClick` receives a second argument, whose `rect()` says where the button is whoever drew it.
- **A message whose notice is taken away can be regenerated and edited again.** It stayed closed until the thread was drawn anew.
- **`moveConversationTo` is not read any more**, and is deprecated: the list of groups is a step of the menu, named by its entry (`moveConversation`).
