---
'@aparte/core': minor
'@aparte/locales': minor
'@aparte/plugin-a2ui': minor
'@aparte/plugin-model-selector': minor
'@aparte/provider-openai-compat': minor
'@aparte/react': minor
'@aparte/vue': minor
'@aparte/svelte': minor
'@aparte/angular': minor
---

Where editing is on, ArrowUp in an empty composer now edits your last message (edit-last-key="off" turns it off); setupQuoteSelection(), setupRegenerateWith() and the new @aparte/plugin-a2ui do nothing until called, and Continue shows only under a reply whose provider declares continueRequest.

**Nothing to change in your code** unless you want ArrowUp to keep doing nothing: `edit-last-key="off"` on `<aparte-chat>` or `<aparte-composer>`, `editLastKey="off"` on the four framework components.

- **ArrowUp edits your last message.** In a chat where Edit is on (`setBubbleActions({ edit: true })`, or `'edit'` in the user list), ArrowUp pressed alone in an empty composer opens your last message for editing, as ChatGPT and Slack do; Escape there gives the focus back to the composer. A message from another person in the conversation is passed over, and nothing happens while a reply is being written. The bubble's new `startEdit()` is what the key calls, and what a host can call itself.
- **Quote part of a reply.** `setupQuoteSelection()` shows a "Quote" button over a passage selected in an AI reply, and adds the same action to the reply's row for the keyboard and touch (the whole reply when nothing is selected). The passage goes into the composer as a quote token and reaches the model as Markdown (`> …`), cut at 4,000 characters; `format` changes that. New locale keys `quoteSelection` and `quoteAdded`, in the nine locales.
- **Regenerate with another model.** `setupRegenerateWith()` from `@aparte/plugin-model-selector` adds "Regenerate with…" to the AI's replies, at the start of their row, wherever `retry` is on: a menu of the models `<aparte-model-selector>` lists, and the model chosen writes the reply again as a new version. Its words are the plugin's own, in ten languages.
- **Continue a reply cut off.** A provider can declare `continueRequest(request, partial)`. Under a reply cut at the length limit, or closed on by the page, whose provider declares it, the note offers Continue: it sends `aparte-continue`, and `AparteClient` streams the rest into the same message, which keeps its model, with `_meta.continuation` on the request. Only the last reply offers it, never after Stop, never under a reply that called a tool or wrote nothing yet, and never where a runner runs the model elsewhere. A request that ends on the reply so far is carried on token for token; one that asks anew is joined at a word. A Continue that fails leaves the reply cut, with the error under it. `@aparte/provider-openai-compat` takes `continue: 'prefill' | { prompt }`; left out, there is no Continue. A host without `AparteClient` carries a reply on with `createStreamAdapter({ resumeLast: true })` (`'word'` for a model asked anew). New locale key `continueReply`, in the nine locales; the chat's wrappers gain the event (`onContinue`, `@continue`, `on:continue` and `oncontinue`, `(continue)`).
- **A2UI: an interface the model composes.** The new `@aparte/plugin-a2ui` reads A2UI v1.0: `setupA2ui({ render, onAction })` draws each ```` ```a2ui ```` block of a reply with your own components — no catalog's look ships — and `ctx.write` binds a field to the surface's data model. A button sends the spec's action message (its context read at the press) to `onAction`, with the block's element, for the chat it is in; without `onAction`, `ctx.act` is absent and a button draws as one that does nothing. `readA2uiMessages`, `applyA2uiMessages`, `resolveA2uiValue`, `writeA2uiValue` and `a2uiChildren` work with no DOM. Only fenced blocks are read: A2UI in a tool's result and the AG-UI binding wait for a producer.
- **A retry can name its model.** `aparte-retry` carries `modelId` and `providerId`, as `aparte-send` does; `AparteClient` runs that turn on them, records them in `message.model`, and leaves the chat's model as it was. A provider the retry names that the page does not have is said on the new reply.
- **An action that starts a turn can wait for the turn.** `whileBusy: 'disable'` on a registered action disables it while a reply is being written and while the AI is off for the conversation, as Regenerate and Edit are.
