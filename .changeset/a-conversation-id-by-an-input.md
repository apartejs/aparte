---
'@aparte/angular': minor
---

`injectChatSession` takes the conversation's id as a function: `conversation: { manager, id: () => this.id() }`.

For an id that comes by an input of the component, which has no value yet when a field is made. A string works as before.
