---
'@aparte/core': minor
'@aparte/engine': minor
'@aparte/locales': minor
---

**A tool approval survives a reload: the person who comes back is asked again, and a yes runs the tool once.**

It used to come back as *Stopped*. The question is asked where the reply was left, the same reply goes on, and two tabs that both say yes run the tool once. A page closed while the tool ran asks again and says that it may have run already; a no then tells the model so too.

Opening a conversation runs nothing, however old it is: a question left open is asked to the person, even where your own `approvalResolver` decides of new calls.

**On a store of your own without `update`, a tool may run twice: a tab that still shows the question writes it back over the answer another gave.** Add `update` to the adapter, or make the tool safe to run again.

An `approvalResolver` of yours still decides of a call nobody answered. Of one the page closed on while it ran, the person is asked.

An approval that nobody can be asked for (no panel in the chat, no `approvalResolver`, no session that reads the list) now ends with a warning, where the reply waited for ever.

`runStreamAgent` takes `answers`: the calls the last assistant message left open are taken first, with the answers you give, and the others are asked for. A tool call that a person allowed carries `approved: true`, saved with it. New locale key: `approvalMayHaveRun`.
