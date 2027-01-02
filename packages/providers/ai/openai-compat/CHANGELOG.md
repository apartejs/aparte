# @aparte/provider-openai-compat

## 1.22.1

## 1.22.0

## 1.21.1

### Patch Changes

- 8712e16: In Safari, the page no longer freezes for good as a reply ends. Nothing to change in your code.

  It happened once in some thousands of replies. Safari runs script inside `reader.releaseLock()` while it holds a lock that its garbage collector asks for: a collection that fell in that instant never ended. None of these packages calls it any more. If your own code reads streams in Safari, leave that call out too: a reader goes with its stream.

## 1.21.0

## 1.20.0

### Minor Changes

- 142e9d7: A model can declare the reasoning levels it takes (`AparteAIModel.reasoning`), `<aparte-reasoning-selector>` lets a person pick one, and openai-compat and ai-sdk send it; nothing changes for a model that declares none.

  - **Any level the model's API takes.** A level is an effort word (`'low'`, `'xhigh'`, `'max'`, a word a server defines) or a token budget (`8192`), with the label you choose. Core never reads it: it compares it to the declared values, so a word it has never heard of passes as it is.
  - **Sent only where it is declared.** The level picked goes into the config (`AparteModelConfig.reasoning`); a turn puts it on the request (`AparteChatRequest.reasoning`) only when that turn's model declares it, so a model that does not take a level never receives it. `AparteConfig.getModel(providerId, modelId)` finds the model a turn runs on.
  - **`<aparte-reasoning-selector>`** (`@aparte/plugin-model-selector`) lists the selected model's levels and is absent for a model that declares none. It shows the model's `default` until a level is picked, is named by its placeholder ("Reasoning" in the chat's language by default), and follows the composer's `disabled`. The level picked is not saved across a reload.
  - **openai-compat** writes an effort word as `reasoning_effort`, and a token budget only where the server reads one: the `OPENROUTER` preset writes `reasoning: { effort }` or `reasoning: { max_tokens }`, `LLAMACPP` a budget as `reasoning_budget_tokens`, `VLLM` as `thinking_token_budget`. Elsewhere a budget is not sent, with one warning, since `reasoning_effort` takes words. The new `reasoning` option writes a level for any other server; it replaces the preset's writer, and a level it returns `undefined` for goes the default way. A level is written only when the provider's own `models`, or the list it fetched, declares it, which bounds what a page can ask of a server behind `createAparteChatHandler`. `fetchModels` keeps the levels declared for an id, and reads the ones OpenRouter lists for each model (`reasoning.supported_efforts`, `default_effort`): `OPENROUTER`'s models get the picker with nothing to declare, lightest first, and what an app declares wins.
  - **ai-sdk** hands an effort word to the SDK's own `reasoning` setting; the new `reasoning` option writes what the SDK does not take (a token budget, usually as `providerOptions`, typed `AiSdkReasoningSettings`), and a level it returns `undefined` for goes the default way.
  - **The config announces levels that arrive** with a fetched list, so a picker mounted before a local server answered still appears.
  - **A reply goes on at the level it ran at.** The level is recorded on the reply (`AparteMessage.model.reasoning`, beside its temperature), and Continue and a pause resumed after a reload send that level, not the one picked since.

## 1.19.0

### Minor Changes

- 20bfe95: Where editing is on, ArrowUp in an empty composer now edits your last message (edit-last-key="off" turns it off); setupQuoteSelection(), setupRegenerateWith() and the new @aparte/plugin-a2ui do nothing until called, and Continue shows only under a reply whose provider declares continueRequest.

  **Nothing to change in your code** unless you want ArrowUp to keep doing nothing: `edit-last-key="off"` on `<aparte-chat>` or `<aparte-composer>`, `editLastKey="off"` on the four framework components.

  - **ArrowUp edits your last message.** In a chat where Edit is on (`setBubbleActions({ edit: true })`, or `'edit'` in the user list), ArrowUp pressed alone in an empty composer opens your last message for editing, as ChatGPT and Slack do; Escape there gives the focus back to the composer. A message from another person in the conversation is passed over, and nothing happens while a reply is being written. The bubble's new `startEdit()` is what the key calls, and what a host can call itself.
  - **Quote part of a reply.** `setupQuoteSelection()` shows a "Quote" button over a passage selected in an AI reply, and adds the same action to the reply's row for the keyboard and touch (the whole reply when nothing is selected). The passage goes into the composer as a quote token and reaches the model as Markdown (`> …`), cut at 4,000 characters; `format` changes that. New locale keys `quoteSelection` and `quoteAdded`, in the nine locales.
  - **Regenerate with another model.** `setupRegenerateWith()` from `@aparte/plugin-model-selector` adds "Regenerate with…" to the AI's replies, at the start of their row, wherever `retry` is on: a menu of the models `<aparte-model-selector>` lists, and the model chosen writes the reply again as a new version. Its words are the plugin's own, in ten languages.
  - **Continue a reply cut off.** A provider can declare `continueRequest(request, partial)`. Under a reply cut at the length limit, or closed on by the page, whose provider declares it, the note offers Continue: it sends `aparte-continue`, and `AparteClient` streams the rest into the same message, which keeps its model, with `_meta.continuation` on the request. Only the last reply offers it, never after Stop, never under a reply that called a tool or wrote nothing yet, and never where a runner runs the model elsewhere. A request that ends on the reply so far is carried on token for token; one that asks anew is joined at a word. A Continue that fails leaves the reply cut, with the error under it. `@aparte/provider-openai-compat` takes `continue: 'prefill' | { prompt }`; left out, there is no Continue. A host without `AparteClient` carries a reply on with `createStreamAdapter({ resumeLast: true })` (`'word'` for a model asked anew). New locale key `continueReply`, in the nine locales; the chat's wrappers gain the event (`onContinue`, `@continue`, `on:continue` and `oncontinue`, `(continue)`).
  - **A2UI: an interface the model composes.** The new `@aparte/plugin-a2ui` reads A2UI v1.0: `setupA2ui({ render, onAction })` draws each ` ```a2ui ` block of a reply with your own components — no catalog's look ships — and `ctx.write` binds a field to the surface's data model. A button sends the spec's action message (its context read at the press) to `onAction`, with the block's element, for the chat it is in; without `onAction`, `ctx.act` is absent and a button draws as one that does nothing. `readA2uiMessages`, `applyA2uiMessages`, `resolveA2uiValue`, `writeA2uiValue` and `a2uiChildren` work with no DOM. Only fenced blocks are read: A2UI in a tool's result and the AG-UI binding wait for a producer.
  - **A retry can name its model.** `aparte-retry` carries `modelId` and `providerId`, as `aparte-send` does; `AparteClient` runs that turn on them, records them in `message.model`, and leaves the chat's model as it was. A provider the retry names that the page does not have is said on the new reply.
  - **An action that starts a turn can wait for the turn.** `whileBusy: 'disable'` on a registered action disables it while a reply is being written and while the AI is off for the conversation, as Regenerate and Edit are.

## 1.18.0

### Patch Changes

- ab94da4: A reply being written is now saved while it streams and reloads marked "interrupted"; a cut stream behind createAparteChatHandler or openai-compat now shows a network error instead of looking finished.

  **Nothing to change in your code.** To turn the saving off: `new AparteConversationManager(adapter, { saveWhileStreaming: false })`.

  - **The reply in progress is saved.** With a conversation manager, the controller saves a reply being written every 5 seconds (`saveWhileStreaming`, in ms; a write that changes nothing is skipped) and when the page is hidden or closes; a switch to another conversation mid-reply saves it the same way. A reload brings it back as it stood, under the note "This reply was interrupted." (`responseInterrupted`, in the nine locales). A tool call still running at that moment is closed in the saved copy with `abortCause: 'page'` (a new value): its row says so (`toolPageClosed`), and the model reads that it may have run. A call waiting for an approval or for its turn did not run and is saved as stopped; a reply paused on an approval by a server is saved with its pause, unmarked, and resumes as before.
  - **A conversation's writes reach the adapter one at a time, in order.** A store that answers out of order (a server behind HTTP) kept whichever save landed last, so a save made mid-reply could replace the finished reply, and a deletion could be undone by a save still on its way.
  - **A saved conversation no longer reloads as still streaming.** Every save of a reply mid-stream (a switch, an unmount) kept `isStreaming: true`, so the conversation came back busy, with Retry and Edit off and the next reply's segments refused.
  - **A cut is not an end.** `parseAparteEventStream` reports a read that fails as `NET_ERROR` (it was an unknown error). A server can send `Aparte-Stream-End: done` (`APARTE_STREAM_END_HEADER`) to say its stream always ends with a `done` line; `AparteBackendTransport` then reads a close without one as a cut. `createAparteChatHandler` sends that header, exposes it to a cross-origin page, and ends with `done` every stream its adapter finished. A backend that sends no header is read as before.
  - **openai-compat** reports a connection closed with neither `[DONE]` nor a `finish_reason` as `NET_ERROR`, directly and behind the handler; it used to end the reply there, so half an answer looked whole.
  - **transformers** closes a reply its built-in runner stopped at the token ceiling (`maxTokens`, else 8192) with `finishReason: 'length'`, so the bubble shows the cut-off note; a stop at the model's window is not counted.

## 1.17.2

## 1.17.1

## 1.17.0

### Patch Changes

- c4b8933: Two tool calls a server sends at the same `index` with different ids are now two calls, each with its own arguments.

  A server that numbers `index` per chunk rather than per response sends every call at index 0 (Ollama's /v1 has been seen to). The second call was taken for the rest of the first: one call, run with the second's name on `{}`, and the first lost. A named delta with a new id now opens its own call when the index is held by a call with another vendor id. A call opened by index whose real id arrives later is still one call.

## 1.16.0

## 1.15.1

## 1.15.0

## 1.14.0

## 1.13.1

## 1.13.0

### Minor Changes

- 205d5a9: `sendNames: true` sends a message's author as OpenAI's `name` field; it is on in `presets.OPENAI`.

  Off by default, because other OpenAI-compatible servers refuse the field (Mistral answers 422). The name is fitted to what the API accepts — letters, digits, `_` and `-`, up to 64 characters — and left out when nothing is left of it.

## 1.12.2

## 1.12.1

## 1.12.0

## 1.11.0

## 1.10.1

## 1.10.0

## 1.9.0

## 1.8.0

## 1.7.0

## 1.6.0

## 1.5.0

## 1.4.0

## 1.3.0

## 1.2.0

## 1.1.2

## 1.1.1

## 1.1.0

## 1.0.2

## 1.0.1

## 1.0.0

### Patch Changes

- Updated dependencies [26ddd6c]
- Updated dependencies [e97d464]
- Updated dependencies [0a6dd91]
- Updated dependencies [635f69b]
- Updated dependencies [224afde]
- Updated dependencies [2e5c5ab]
- Updated dependencies [67efebe]
- Updated dependencies [99fcc42]
- Updated dependencies [e97d464]
- Updated dependencies [048864d]
- Updated dependencies [99784ad]
  - @aparte/core@1.0.0

## 0.32.1

## 0.32.0

## 0.31.0

## 0.30.1

## 0.30.0

## 0.29.4

## 0.29.3

## 0.29.2

## 0.29.1

## 0.29.0

## 0.28.3

## 0.28.2

## 0.28.1

### Patch Changes

- d7f8fe0: An LM Studio server that cannot be reached no longer gets a second request to its older `/api/v0/models` API when the context window is read.

  The fallback is for a server that answers without the v1 REST API (an HTTP error); a request that got no answer at all — the server is down, or the page is being left — now ends the probe with no window, as any other failed probe does. In WebKit the second request, sent while a page was being left, surfaced as a page error.

## 0.28.0

### Minor Changes

- c9120ab: A reply from an endpoint that cites its sources now shows them: OpenAI and OpenRouter annotations and Perplexity's source list reach the bubble, and there is a `PERPLEXITY` preset.

  Nothing to change in your code. The stream parser reads `url_citation` annotations (on `delta.annotations`, or `message.annotations` for a server that streams the whole message shape) and Perplexity's root-level `citations` / `search_results`, and ends the turn with one `sources` event just before `done`. An endpoint that sends neither leaves the stream as it was.

  The offsets of an annotation are into the whole message text, so the event waits for the end of the stream and an offset past the end of the text is brought back into it. Perplexity sends no offsets and writes `[1]`, `[2]` into the text: each marker that names a source becomes a citation that the chip replaces, and a marker that names none stays text. The same URL cited for two passages is one source, two sources on one passage are one citation, and a URL is passed on as the endpoint sent it (core's renderer refuses a `javascript:` link, not the provider).

  `presets.PERPLEXITY` points at `https://api.perplexity.ai` and declares the Sonar models; with the new `listsModels: false`, `fetchModels` serves them without asking a `GET /models` Perplexity does not have. A `[1]` inside code is not taken for a marker. A non-streamed answer (`stream: false`) is read too, through the adapter's new `parseSources`.

## 0.27.4

## 0.27.3

## 0.27.2

## 0.27.1

## 0.27.0

## 0.26.0

### Minor Changes

- f0b38dd: The provider now tells an overflowing prompt from a bad request: a 400 or 413 whose body says the prompt did not fit is `USAGE_CONTEXT_EXCEEDED`, and so is an error the server streams after its 200. Nothing for you to change; with `@aparte/plugin-compaction`, core compacts and sends the turn again instead of showing the error.

  What is new, all additive:

  - `provider.classifyError(status, body)` (the `AparteFormatAdapter` method core's direct transport and `createAparteChatHandler` call): `USAGE_CONTEXT_EXCEEDED` for a 400 or 413 whose `error` says `context_length_exceeded`, or whose message, type or code matches "maximum context length", "context length", "context size has been exceeded", "exceed_context_size_error", "exceeds the available context size" or "prompt is too long" (any case). Every other status and body is left to the status.
  - The mid-stream `error` event the provider emits for the same payloads carries `code: 'USAGE_CONTEXT_EXCEEDED'`; so does the error `parseText` throws for a 200 body that is an overflow (LM Studio). Any other error carries no code, as before.

  Needs `@aparte/core` with the same release to be acted on; older cores ignore the code and show the error as they did.

- 45ed986: Errors a server sends mid-stream now surface as errors, a reply's finish reason is reported, and the context window of LM Studio, Ollama, llama.cpp and vLLM models is read.

  Three changes, none of which asks you to touch your code:

  - **Stream errors.** A server that answers `200` and then streams `data: {"error": {...}}` (LM Studio on a context overflow, OpenAI and vLLM mid-stream) used to end the turn on an empty `done`: an empty reply marked completed. The line is now an `error` event carrying the server's message, and the stream ends there without a `done`. The non-streaming path throws the same message for a `200` body that has `error` and no `choices`, where it returned `''`.
  - **Finish reason.** The last non-null `finish_reason` travels on every `done` as `finishReason`: `stop`, `length`, `tool-calls` (`tool_calls` and `function_call`), `content-filter`, or `other` for anything else. A server that never says leaves it off.
  - **Context window.** `fetchModels` read only `context_length`, so a local model had no `contextWindow`: the gauge never showed and compaction never triggered while the server truncated silently. It now reads `context_length`, `max_model_len`, `context_window` or `max_context_length` from the `/models` entry, and the new `server` option (`'lmstudio' | 'ollama' | 'llamacpp' | 'vllm'`) makes one extra request at the endpoint's origin for the window the server actually serves: LM Studio's `/api/v1/models` (a loaded model's `context_length`), Ollama's `/api/ps`, llama.cpp's `/props`. A failing probe leaves the models without a window, with one warning. A `contextWindow` you declare on a model in `models` wins over anything read.

  The `LMSTUDIO` and `OLLAMA` presets now set `server`, and two presets are new: `LLAMACPP` (`http://localhost:8080/v1`) and `VLLM` (`http://localhost:8000/v1`).

  An unloaded LM Studio model, and an Ollama model not currently loaded, get no window rather than the trained maximum: that number is not what the server will run with, and a gauge drawn against it is worse than none.

## 0.25.0

## 0.24.0

## 0.23.0

## 0.22.0

## 0.21.0

## 0.20.0

## 0.19.3

## 0.19.2

## 0.19.1

### Patch Changes

- 1c6666a: New: `extraBody` on `createOpenAICompatProvider` adds vendor fields to every request body (#101). For example, `extraBody: { thinking: { type: 'disabled' } }` turns off a GLM model's reasoning on Z.ai.

  It is the body's counterpart of `extraHeaders`. The fields the adapter writes stay its own (`model`, `messages`, `temperature`, `max_tokens`, `stream`, `stream_options`, `seed`, `tools`, `tool_choice`): an `extraBody` key with one of those names is ignored.

## 0.19.0

## 0.18.0

## 0.17.3

## 0.17.2

## 0.17.1

## 0.17.0

### Minor Changes

- edd2f06: A tool turn is now an `assistant` message carrying `toolCalls` and a `tool` message carrying `toolCallId`; the `'tool_call'` and `'tool_result'` roles are gone.

  **Who has to change something.** Only code that BUILDS an `AparteChatMessage[]` by hand: a `history` function, a `requestInterceptor` that inspects roles, or a host mirroring `onHistoryAppend` into a log of its own. Nothing that uses `AparteClient` normally, and no provider you did not write yourself.

  **The mapping**, as two lines:

  ```diff
  - { role: 'tool_call',   content: '', precedingText: T, toolCalls: C }
  + { role: 'assistant',   content: T,                    toolCalls: C }

  - { role: 'tool_result', content: R, toolCallId: I }
  + { role: 'tool',        content: R, toolCallId: I, toolName: N }
  ```

  `precedingText` is **removed, not deprecated** — no alias, no compatibility shim: before 1.0 a rename is a rename, and the type error is the migration. What it carried is the assistant message's own `content`; an assistant that said nothing before its calls carries `''`.

  `toolName` is new and optional, on a `tool` message. Set it and the AI SDK bridge stops guessing `'unknown'` for a result whose call it cannot find, and `@aparte/provider-scenario` routes on the name without scanning back. Both still fall back to the declaring assistant message when it is absent.

  **Your stored conversations need nothing.** Persistence holds `AparteMessage`, whose role is always `user` or `assistant`; no tool turn was ever written to IndexedDB. The conversation schema version is unchanged.

  **If you hold the envelope by reference** — the rule `onHistoryAppend` already stated for `toolCalls` — note that `content` is now the field that is finalised after you are notified: a provider that streams text after its first call re-reads it at the turn's end. Hold the reference, not a snapshot, or serialise only once the turn's last `tool` message has arrived. A snapshot used to lose a trailing clause; it now loses the whole sentence.

  Why the shape changed: every message API in use — OpenAI-compatible, Anthropic, the AI SDK — expresses a tool round-trip as an assistant turn that declares its calls plus one message per result. Two roles of our own meant every provider translated on the way out, every consumer learned a vocabulary that matched no documentation they had read, and the assistant's own sentence lived in a field (`precedingText`) that only this library had a name for. This is the last known structural breaking change to the message type before the beta.

### Patch Changes

- 6e57533: A tool call a server addresses by `index` in one chunk and by `id` in the next is one call again, and a minted id can no longer collide with the server's own. Nothing to change on your side.

  The parser picked ONE key per delta — `index` when it was there, `id` otherwise — so a vendor that used both, one at a time, produced two calls: the first with the name and no arguments, the second with the arguments and an empty name. The turn ran the tool on `{}` and then held a call it could not answer, so the reply came back blank. Both are addresses, not identities: a delta's keys are now aliases that resolve to the same accumulated call, and whichever key is already known names it. When a delta carries only addresses the parser has not seen yet, its function name decides — a name appears only on a call's first delta, so a nameless delta continues the call before it and a named one opens its own. That covers the vendor whose chunks never carry both addresses at once, in either order.

  The id minted for a call a vendor sends without one reads `aparte-call-1` rather than `call_1`, which is what an OpenAI-shaped server calls its own first call: a turn mixing an id-less call with a real `call_1` used to mint a duplicate of it.

- 7802512: Parallel tool calls survive a server that omits `tool_calls[].index`, a call with no `id` gets one, and a forced `toolChoice: { name }` reaches the endpoint instead of being downgraded to `auto`. Nothing to change on your side.

  `index` was the accumulation map's only key, and it is a streaming convenience rather than part of the function-call payload — plenty of compat servers leave it out. Every call of such a turn landed on slot 0: the second `id` and `name` overwrote the first, the two argument strings concatenated into non-JSON, and the turn ran ONE tool on `{}` while the model was told it had two answers. The only trace was a console warning naming "malformed arguments JSON", which reads as the model's fault. The key is now `index`, else `id`, else the function name — which in this format appears only on a call's first delta, so a nameless chunk still continues the call before it.

  An id is minted (`call_1`, `call_2`, …) when the vendor sends none; a real id arriving in a later chunk still wins. `id: ''` used to travel, and downstream it is an identity: the transcript keys a row on `tool-${id}` and the history files a result under `toolCallId`, so two id-less calls in one turn shared one row — the second call's result was written onto the first call's line — and one history slot an OpenAI-shaped endpoint rejects on the next turn.

  `tool_choice` was written as `'auto'` unconditionally whenever tools were present. `{ name }` is a shape the agent loop passes straight through (it intercepts only `{ name, input }`, the synthetic call it runs itself), and the ai-sdk bridge has always honoured it, so the same request forced a tool on one provider and not on this one.

- b5b103d: A message still carrying the old `'tool_call'` or `'tool_result'` role is skipped with one console warning that names the new shape; the warning goes away in 0.18. Only code that builds an `AparteChatMessage[]` by hand — a `history:` function, a `requestInterceptor`, a mirror of `onHistoryAppend` — can be affected, and the warning tells it exactly what to write.

  `AparteChatMessage.role` no longer allows either value, so this is code compiled against an older aparté reaching a newer provider — the one case a type cannot catch. The two mappers used to fail differently and both badly: the OpenAI-compatible adapter put the unknown role on the wire, where it is a 400 for the whole request, and the AI SDK bridge let it fall through to a `user` turn, so the model read a tool result as something the person had typed. Each mapper now warns once per role and skips the message. A warning is not an alias: it does not make the old shape work, it names the new one.

## 0.16.11

## 0.16.10

## 0.16.9

## 0.16.8

## 0.16.7

### Patch Changes

- 9df0877: Every package names its documentation page (`homepage`) — nothing in the code changes.

  npm shows the link first on each package page; none of the twenty had one. Each now
  points at its own docs page, verified live before it was written.

## 0.16.6

## 0.16.5

## 0.16.4

## 0.16.3

## 0.16.2

## 0.16.1

## 0.16.0

### Patch Changes

- a9a3ce4: A streamed turn that ends on `finish_reason: 'stop'` or `'length'` (or a bare `[DONE]`) after tool-call deltas now emits the accumulated `tool_use` events instead of dropping them — a call cut mid-arguments is dropped with a console line rather than run on `{}`. The accumulator no longer inherits from `Object.prototype` and a vendor's `index` is made a number, so a chunk whose `index` is `"__proto__"` pollutes nothing.

## 0.15.1

## 0.15.0

## 0.14.0

## 0.13.1

## 0.13.0

### Patch Changes

- c236992: Fixed: every package accepted a `@aparte/core` it cannot actually work with.

  All fourteen declared `"@aparte/core": ">=0.7.0 <1.0.0"` while sitting at 0.12.1 and
  importing symbols core does not export before 0.11.0 (`AparteElementAttributes`,
  `AparteTemplateAttrs`, `AparteElementTagName`) or before 0.12.0 (`AparteUiEventName`) —
  read from `src/index.ts` at each release tag, not inferred. npm and pnpm both ACCEPT
  `@aparte/react@0.12.1` beside `@aparte/core@0.7.0`, say nothing, and hand you a tree
  whose types cannot compile.

  These packages are published in lockstep and are never tested apart, so the floor is the
  release. It now says so, and `pnpm version-packages` moves it with every bump — the floor
  went stale because the bump was the one place nothing updated it.

## 0.12.1

## 0.12.0

## 0.11.0

## 0.10.0

## 0.9.0

## 0.8.0

### Minor Changes

- 688a231: Remediation of a from-scratch audit: four CRITICAL and nineteen MAJOR defects, plus the
  guards that make each class unrepeatable.

  **Fixes you will notice**

  - **Pressing Stop no longer erases the answer.** A stopped turn replaced everything
    already streamed with an error bubble, and never dispatched `aparte-message-aborted`.
    Three separate paths had to be closed: an abort arriving while the loop was parked on
    its read, `openai-compat` reporting an `AbortError` as a stream error where `ai-sdk`
    stays quiet, and a rejection escaping `transportCall` before the first event.
  - **A code fence split across deltas no longer eats the text before it**, and no longer
    leaks a literal ` ```python ` into the message.
  - **A split `<artifact` tag no longer loses its whole lifecycle.** `<` and `artifact` are
    separate tokens in most vocabularies, so whether artifact events fired depended on
    where the tokenizer cut.
  - **A turn the human stopped, stops.** A rejected tool no longer lets the rest of that
    turn's tool calls run.
  - **`compact()` only touches its own chat.** With two clients on a page, one event made
    both summarise the same conversation and wiped the other with no summary.
  - Retrying the first message no longer resends the whole conversation. Viewport listeners
    no longer accumulate when the element is moved in the DOM. A stream we walk away from
    is cancelled rather than left generating.

  **Breaking**

  - **A previewable artifact no longer runs the model's code without a user gesture.** The
    card opened on Preview with the frame already mounted, so every render of a completed
    artifact — including reloading a persisted conversation — executed model-authored JS.
    It is sandboxed, so this was a prompt-injection surface rather than origin XSS. The
    frame is now created only when the user presses Preview, and is CSP-constrained. An app
    that wants it open must open the tab itself.
  - **`authorize` is required on `createAparteChatHandler`.** The endpoint spends your
    server-held key, and both the JSDoc example and the docs snippet omitted it — the
    copy-paste path was the unauthenticated one. `authorize: () => true` still works, but
    now someone wrote it on purpose. Vendor error bodies are summarised instead of relayed,
    because an OpenAI 401 hands the caller your key's prefix and tail.
  - **`streamRunner: runStreamAgent` finally typechecks.** Making it compile required
    narrowing `role`, mirroring the content-part union and the tool types, declaring
    `modelId`, and removing three index signatures from `@aparte/engine`'s mirror types. A
    consumer who wrote their own `StreamAgentMessage` may need to adjust.
  - `@aparte/engine` no longer re-exports `deriveArtifactKind` — it collided with
    `@aparte/core`'s export of the same name, with a different function behind it.
  - `escapeHtml` / `escapeAttr`, `AparteHostHandlersConfig` and `AparteKeyProvider` are now
    exported from `@aparte/core`.
  - **Ten exports are renamed**, before 1.0 makes their names permanent. The four classes
    gain the prefix every other class already carried, and the six shared defaults gain a
    namespace so they cannot collide with an app's own:

    | before                       | after                               |
    | ---------------------------- | ----------------------------------- |
    | `DirectTransport`            | `AparteDirectTransport`             |
    | `BackendTransport`           | `AparteBackendTransport`            |
    | `MessageRepository`          | `AparteMessageRepository`           |
    | `ConversationManager`        | `AparteConversationManager`         |
    | `DEFAULT_LOCALE`             | `APARTE_DEFAULT_LOCALE`             |
    | `DEFAULT_UI_EVENTS`          | `APARTE_DEFAULT_UI_EVENTS`          |
    | `DEFAULT_ICON_FALLBACKS`     | `APARTE_DEFAULT_ICON_FALLBACKS`     |
    | `DEFAULT_BUBBLE_ACTIONS`     | `APARTE_DEFAULT_BUBBLE_ACTIONS`     |
    | `DEFAULT_HOST_HANDLERS`      | `APARTE_DEFAULT_HOST_HANDLERS`      |
    | `DEFAULT_SKELETON_FALLBACKS` | `APARTE_DEFAULT_SKELETON_FALLBACKS` |

    Functions keep their verb names — `registerDefaultRenderers`, `contentToText`,
    `filesToAttachments` and the rest are unchanged, because prefixing a verb reads worse
    than the inconsistency it would fix.

  - **The config naming is inverted: `AparteConfig` is now the class, and the page-wide
    instance is `aparteGlobalConfig`.** `AparteConfigClass` is gone.

    ```diff
    - import { AparteConfig, type AparteConfigClass } from '@aparte/core';
    - AparteConfig.setMarkdownProvider(provider);
    - function configure(config: AparteConfigClass) {}
    + import { aparteGlobalConfig, type AparteConfig } from '@aparte/core';
    + aparteGlobalConfig.setMarkdownProvider(provider);
    + function configure(config: AparteConfig) {}
    ```

    One `sed` covers a whole consumer, and the order matters — run the instance first, so
    that `\bAparteConfig\b` cannot yet match the class:

    ```bash
    # 1. the instance, then 2. the class. Never the reverse.
    grep -rlE '\bAparteConfig(Class)?\b' src \
      | xargs perl -pi -e 's/\bAparteConfig\b/aparteGlobalConfig/g'
    grep -rl 'AparteConfigClass' src \
      | xargs perl -pi -e 's/\bAparteConfigClass\b/AparteConfig/g'
    ```

    It rewrites string literals too, so a log prefix of your own like `[AparteConfig]`
    becomes `[aparteGlobalConfig]` — harmless, but check your diff if you grep your logs.

    Two reasons this happens now rather than never. `AparteConfigClass` was not a name, it
    was an admission — the `Class` suffix existed only because the good name was taken by an
    object, and PascalCase means constructor everywhere else in the ecosystem, so
    `AparteConfig.setMarkdownProvider(...)` read as a static method to every reader. And the
    library moved under it: since config became per-instance, the global singleton is one
    config among several and the one we recommend least. Giving it the canonical name
    pointed at the case we want people to outgrow; `aparteGlobalConfig` says at every call
    site which config you are touching.

  - **`@aparte/provider-transformers`: `terminateWorker()` no longer bricks the provider.**
    Called while a generate was in flight, it dropped the pending streams but left their
    serialization slots unresolved — so the next `chat()` awaited a promise that could never
    settle. No error, no rejection: the stream simply never started again, for the life of
    the page. The worker-error path already released those slots, with a comment explaining
    why; `terminateWorker`, 240 lines below it, did not.

    Its state is still **tab-scoped, on purpose**, and now says so: one worker, one loaded
    model, one generate at a time, with `setComputeDevice` / `setMaxCachedModels` /
    `setHardwareTierModels` applying page-wide. A local model is 1–2 GB of weights and one
    WebGPU pipeline, so a worker per chat would mean N copies resident in one tab — the
    failure this package exists to avoid. Two chats on the same model share the load, which
    is the case it is for. Two chats on _different_ models serialize and, at the default
    budget of one cached model, can evict and reload gigabytes between turns — that used to
    happen in silence and now warns once, naming both models.

    `TransformersProvider.chat` is also declared non-optional now, so consumers stop needing
    `provider.chat!(...)`.

  - **Seven documented event contracts are gone, because those events never existed.**
    Not "undocumented" — the name appeared in the repo only in its own declaration.
    `aparte-artifact-open` sat in the event map with a detail type asserting it is
    "dispatched by the artifact pill when a user clicks it"; three hits repo-wide, all
    three its own declaration.

    | removed                             | why                                                                                                             |
    | ----------------------------------- | --------------------------------------------------------------------------------------------------------------- |
    | `AparteTokenEventDetail`            | `aparte-token` is dispatched nowhere                                                                            |
    | `AparteMessageEventDetail`          | `aparte-message` is dispatched nowhere                                                                          |
    | `AparteStatusEventDetail`           | `aparte-status` is dispatched nowhere                                                                           |
    | `AparteToolActionDetail`            | its JSDoc names `aparte-tool-action`, which does not exist                                                      |
    | `AparteSegmentActionEvent`          | `aparte-segment-action` does not exist                                                                          |
    | `AparteConversationUnarchiveDetail` | a dead type on a live event — the dispatcher types both archive branches with `AparteConversationArchiveDetail` |

    Two were renamed rather than deleted, because their shape was right and only the
    event they named was wrong:

    ```diff
    - import type { AparteArtifactOpenEventDetail, AparteSegmentUpdateEvent } from '@aparte/core';
    + import type { AparteArtifactRedownloadEventDetail, AparteSegmentUpdateEventDetail } from '@aparte/core';
    ```

    `AparteArtifactRedownloadEventDetail` is field-for-field what the Download button
    really dispatches. `AparteSegmentUpdateEventDetail` was a detail, not an event, and
    had never reached a package entry point at all — so you could bind an event listed
    in the published API table and never name its detail. Same for
    `AparteConversationArchiveDetail`, now exported.

  - **Twenty events gained a typed `detail`, so the cast the docs promised you would
    never write is finally unnecessary.** The map carried 17 entries against 37 events
    that dispatch a detail. Fourteen had no declared type anywhere — including
    `aparte-file-gen-ready` / `-error`, where core renders a "Running sandbox…" card and
    waits on `window` for an event nothing in the library emits, so a consumer had to
    reverse-engineer six fields from an inline cast to make a binary artifact ever
    finish. Six more had a public detail type and still forced a cast at every listener.

    Additive for your code, and `check:event-map` now enforces both directions: an event
    with a detail must be in the map, and a map entry must correspond to a real event.

  - **`AparteThemeVariables` is `{ [K in `--aparte-${string}`]?: string }`.** It was a
    hand-written list of 33 CSS properties, ten of which are neither declared nor read
    anywhere in aparté — so it autocompleted ten knobs that do nothing — while the real
    surface is 254 tokens. You lose autocomplete and gain a type that cannot lie; the
    231 tokens the old list omitted, the whole `aparte-select` surface included, now
    typecheck. The discoverable list is the generated CSS-variables reference.

  - **One name for the imperative surface: `AparteChatImperativeApi`.** React exported it
    as `AparteChatHandle`, Vue and Svelte as `AparteChatInstance`, and Angular exposed no
    name at all — one contract wearing three names in a suite that publishes all four
    together in lockstep. Both aliases are gone; every wrapper now re-exports the canonical
    type straight from `@aparte/core`, which is also where its documentation lives, so the
    names cannot drift again.

    ```diff
    - import { AparteChat, useAparteChat, type AparteChatHandle } from '@aparte/react';
    + import { AparteChat, useAparteChat, type AparteChatImperativeApi } from '@aparte/react';
    ```

    Same rename for `AparteChatInstance` in `@aparte/vue` and `@aparte/svelte`. Nothing
    about the shape changed — it was already an alias of the same type in all three.

  - **`AparteAIProvider` is a union instead of one permissive interface.** It had three
    required members and fifteen optional ones, holding two mutually sufficient execution
    surfaces — a `chat()` that owns its own I/O, or the format-adapter surface a transport
    drives — discriminated at **runtime** by `isFormatAdapter()`. So
    `{ id, getMetadata, getModels }` typechecked, registered without a word, and failed on
    the first message. A half-built adapter (`buildRequest` but no `parseStream`) did the
    same, and so did a complete adapter with no way to present a key.

    Now the compiler answers "which half did you implement?". Every member of both
    surfaces stays reachable on the union — optional on the arm that does not require it —
    so `typeof p.buildRequest === 'function'` probes and `isFormatAdapter()` narrowing are
    unchanged, and a provider implementing both surfaces is still valid. If your provider
    was complete it compiles as before; if it was one of the shapes above, it never worked.

  - **Every satellite's peer on `@aparte/core` is now the lockstep range** (`~0.8.0`)
    instead of `>=0.5.0-alpha.0 <1.0.0`. The suite has always published in lockstep, so
    that range described a compatibility promise nobody was making or testing: npm was
    happy to install `@aparte/react@0.8.0` beside `@aparte/core@0.5.0`, and the failure
    landed at runtime with no warning at install. This very release makes the point —
    under the old range, `@aparte/react@0.8.0` would install against `@aparte/core@0.7.1`
    and then fail on an `aparteGlobalConfig` that does not exist there.

    If you install the packages together, or with `latest`, nothing changes. If you were
    pinning `@aparte/core` behind the wrappers, npm now tells you at install time instead
    of at first render.

  - `@aparte/svelte` ships its `.svelte` sources instead of a precompiled bundle, and
    supports Svelte 4 **and** 5 (`^4.0.0 || ^5.0.0`). Nothing to change in your code, unless
    you were importing from a deep path inside `dist`.
  - Every plugin `setup*` takes an optional trailing `config`, so a plugin can be scoped to
    one chat instead of the global singleton. Existing calls are unaffected.
  - `AparteClient` accepts `toolTimeoutMs`, matching `runStreamAgent`'s option of the same
    name — it was previously a hard-coded constant, so setting it worked on one loop only.

  **Security**

  Nine private copies of the HTML-escaping helper became one; three of them had drifted to
  leave the apostrophe through, which is enough to break out of a single-quoted attribute.
  42 unescaped attribute interpolations were swept (the audit reported 3). Segment lookups
  are scoped to their own children, so a decoy `data-segment-id` in model markdown can no
  longer hijack a human-in-the-loop control. A style declaration containing a backslash is
  rejected outright, and a `data:` image URL must name its subtype.

  `srcset` now goes through the same URL allowlist as `src`. It had only a
  `javascript:`/`vbscript:` substring test, so `srcset="data:text/html,<script>..." `
  passed untouched while the identical URL on `src` was rejected — one allowlist giving
  two answers depending on which attribute carried the URL. Each scheme in the value is
  validated rather than splitting on commas, because a legitimate base64 `data:` URL
  contains one.

  `data:image/svg+xml` is deliberately KEPT in the allowlist, contrary to an earlier plan
  to drop it: inside an `<img>` a data-URL SVG is secure-static in every engine (no
  scripts, no external fetches), and removing it would break a model emitting an inline
  chart. What it must not do is travel — an app that moves such a URL into an `<object>`,
  `<embed>` or an iframe leaves secure-static mode, and that constraint belongs to
  whoever re-hosts it.

  **Also in this release**

  - **Elicitation stops inventing refusals.** With no presenter registered,
    `requestUserInput()` resolved `{ action: 'cancel' }` in silence: your tool reported a
    refusal the user was never asked for, and the model answered as though they had
    declined. It still resolves `cancel` (a question nobody can render cannot be awaited)
    but now warns once, and the guide shows the `<aparte-elicitation>` element you must
    place — it registers itself on connect, so nothing happens until it is in your markup.
  - **`@aparte/svelte` publishes resolvable types.** `types` was not first in its
    `exports` block, and export conditions are order-sensitive, so TypeScript could not
    resolve the package's types at all. The `svelte` condition now carries its own `types`,
    matching how core's `node` condition is built.
  - `escapeHtml` / `escapeAttr` / `cssEscape` are documented with an example instead of
    being mentioned in passing: which one belongs in markup, which in an attribute, which
    in a selector, and why the apostrophe matters. They were exported all along while a
    comment in their own file claimed they were internal.
  - `AparteClientOptions.toolTimeoutMs` is in the config reference. The `config` argument
    every plugin `setup*` takes is documented with an example — it was named nowhere, and
    it is what lets two chats on one page use different providers.

  - **Segment renderers are per config too, so the `config` prop is now honest end to
    end.** `registerSegmentRenderer`, `unregisterSegmentRenderer`, `getSegmentRenderer`,
    `getAllRenderers`, `collectRendererStyles`, `registerDefaultRenderers` and
    `declineDefaultRenderers` all take an optional trailing config; omitted, they act on
    the ambient or global one exactly as before, so no existing call changes.

    This was the other half of the wrappers' promise. A plugin's providers were already
    scoped, but the registry deciding WHICH renderer draws a segment was a module-level
    Map — two chats on a page shared their segment renderers whatever config they were
    given. `AparteClient({ config, autoRegister: false })` was affected the same way: it
    declined the built-ins on the global config rather than on its own, muting the wrong
    chat.

  - `thinkingDelimiters` is documented, including the two pairs recognised by default and
    the fact that only the bring-your-own-loop path can reach it.

  **A Safari bug the new browser suite found, and closed**

  In framework mode — what every React / Vue / Svelte / Angular consumer runs — a streamed
  transcript settled a deterministic 31px short of the bottom on Safari and stayed there,
  so the last line of a reply sat under the fold. A timeline of a streamed turn showed the
  content settling in TWO layout passes (1118 → 1121 → 1152 px): `scrollTop = scrollHeight`
  ran against the middle one and nothing ran again afterwards. Auto-follow was armed the
  whole time — the viewport was not disarmed, it was satisfied, because "am I at the
  bottom?" is answered with a 50px tolerance that is right for keeping auto-follow armed
  and wrong as a definition of anchored.

  Fixed by a bounded re-check over the next few frames, which stops as soon as the gap is
  closed and re-reads the auto-follow flag every frame so a reader who scrolls away
  mid-settle is left alone. It exists only because a browser test drove a real progressive
  stream through a real engine; no unit test could see it, and the suite that shipped before
  this release delivered every reply atomically.

- 1603015: No tool ever reached the model, and three smaller things a first test session found

  All four of these came out of one person sitting down with the examples and a local
  LM Studio, which found in twenty minutes what four from-scratch audits had not. The
  pattern is worth naming: an audit reads the code, a user runs it.

  **A registered tool was never sent.** `AparteClient` gates the request's `tools`
  array on `getCurrentModel()?.capabilities?.includes('function_calling')`. Three
  facts made that gate permanently closed on the documented primary path:
  `getCurrentModel()` read `provider.getModels()` — the synchronous, hand-declared
  list — which every preset of `@aparte/provider-openai-compat` leaves empty because
  a compat endpoint's list only exists after a `GET /models`; `fetchModels()` never
  wrote its result anywhere the resolver could see; and it declared only
  `['streaming']`. So `getTools()` held the tool the app had registered and
  `tools: []` went on the wire. The model then answered, correctly, that it had no
  such tool — which is exactly what a tester saw, with no error and no warning
  anywhere. The whole tools guide, `needsApproval`, human-in-the-loop approval and
  `@aparte/plugin-ask-user` were inert.

  Three changes, each with the reasoning where it lives. `AparteConfig` caches what
  `refreshProviderModels()` brings back and `getCurrentModel()` consults it before
  the static list. `openai-compat` declares `function_calling`, because a `tools`
  array is a property of the wire format it implements, not a guess about the model —
  `/models` returns `{id, object, owned_by}` and will never say otherwise, so waiting
  for it to declare the capability means never declaring it. And the gate now asks
  whether the model said it CANNOT rather than whether it said it can: a model that
  declares its capabilities and omits function calling is still honoured, but an
  unknown model — the common case — no longer turns an explicit `registerTool` into a
  silent no-op. Over-sending means a model that cannot call a tool does not call one;
  under-sending was silent and total. Two end-to-end tests that had been parked on
  this decision are now running.

  **`requireModelSelection` is enforced by the thing that runs the turn.** It was
  drawn by `aparte-composer` — greying itself, refusing `submit()` — and enforced
  nowhere else, so any other route to an `aparte-send` walked past it: a suggestion
  chip, a "try this prompt" button, a host dispatching the event itself. The turn
  then ran with `config.defaultModel || ''`, an empty model id on the wire. Reported
  from an example, where the chips above the composer stay clickable while the
  composer is visibly greyed out waiting for its model list. The client now refuses
  such a send and says why, because the developer is who can fix it — an app that
  gates should disable its own affordances too.

  **The model selector's dropdown was ordered by a race.** It fetches every
  provider's `/models` in parallel and pushed each result as it arrived, so the order
  — and therefore what `auto-select` lands on — was decided by whichever endpoint
  answered first. A cloud provider on a CDN beats a local server that has to wake up,
  which means an app registering `[local, local, cloud]` could land on the paid one,
  and on a different one after a reload. The list is indexed by registration order
  now: `auto-select` documents itself as "the first model", and first has to mean
  first.

  **And the guide that described the old gate** said tools are sent "only when the
  selected model's `capabilities` include `function_calling`", which was true and is
  the sentence that made the behaviour look intended rather than broken.

## 0.7.1

## 0.7.0

## 0.6.1

## 0.6.0

## 0.5.0-alpha.0

### Patch Changes

- Updated dependencies [cd7adfc]
- Updated dependencies [3edb766]
- Updated dependencies [3b026bb]
  - @aparte/core@0.5.0-alpha.0

## 0.4.0-alpha.0

### Patch Changes

- 8286e3f: Two provider contracts now say what they actually do.

  `createOpenAICompatProvider` returns `AparteAIProvider & AparteFormatAdapter`. The
  factory has always supplied `buildRequest` / `parseStream` / `authHeaders` /
  `defaultEndpoint`, but the declared type left them optional (right for
  `AparteAIProvider` in general, since a provider may own its I/O through `chat()`) —
  so callers driving the adapter themselves had to add `!` or write a check that
  cannot fail.

  `@aparte/provider-transformers` warns once when it drops `tool_call` / `tool_result`
  turns from the prompt. Tool calling is out of scope for v1, but the turns were
  filtered silently: an app with registered tools got a model that never saw the call
  or its result, with nothing to explain it.

- bebc201: Usage is no longer lost on a turn that ends with a tool call. `parseStream` emitted
  `done` and returned as soon as it saw `finish_reason: 'tool_calls'` — but under
  `include_usage` (which `buildRequest` requests) the usage-only chunk arrives _after_
  the finish chunk, so `done.usage` was `undefined` for every tool-call turn. On a chat
  that goes unnoticed; on an agent it is most turns. The parser now emits the
  `tool_use` events and keeps reading, so the single `done` carries the usage (including
  `cacheReadTokens`).
- Updated dependencies [358bc53]
- Updated dependencies [801622a]
- Updated dependencies [0d4945f]
- Updated dependencies [de57a6a]
- Updated dependencies [50d90a8]
- Updated dependencies [cda5f54]
- Updated dependencies [af5ed3d]
- Updated dependencies [e9909c6]
- Updated dependencies [2336bc5]
- Updated dependencies [79b2795]
- Updated dependencies [9f839e4]
- Updated dependencies [80995ea]
- Updated dependencies [118d4fb]
  - @aparte/core@0.4.0-alpha.0

## 0.3.0-alpha.0

### Patch Changes

- Updated dependencies [d4c448b]
- Updated dependencies [0192d63]
- Updated dependencies [7227dee]
- Updated dependencies [622dc78]
- Updated dependencies [7227dee]
  - @aparte/core@0.3.0-alpha.0

## 0.2.0-alpha.0

### Patch Changes

- 0aefd9b: Robustness fixes surfaced by the code audit:

  - **core `AparteConfig`** — `_notify` isolates each subscriber in try/catch (one throwing
    listener no longer aborts the loop and starves the others); `setLocale`/`extendLocale`/
    `setAvatarProvider` now notify subscribers like every other live setter, so a runtime
    locale/avatar swap propagates to already-mounted components; `refreshProviderModels` is
    typed `Promise<AparteAIModel[]>` instead of `Promise<any[]>`.
  - **engine** — a tool handler is no longer invoked when the run's `AbortSignal` was already
    aborted before the call (a past `abort` event never re-fires on the fresh listener).
  - **provider-openai-compat** — malformed tool-call arguments JSON at
    `finish_reason: 'tool_calls'` and unparseable SSE data lines now log a breadcrumb instead
    of being dropped silently.

- f2d75b0: Fix four teardown/cancellation bugs: the model selector could permanently lock itself out
  of re-rendering if its render threw (now `try/finally`); the Angular Observable to
  async-iterator adapter could hang forever if torn down mid-`await` (its `return()` now
  settles the pending read); and the OpenAI-compat and AI-SDK providers now `cancel()` the
  underlying stream on consumer cancel instead of draining the vendor body to the end (AI-SDK
  also can no longer process a second terminal event).
- Updated dependencies [6ab5682]
- Updated dependencies [930a108]
- Updated dependencies [4065fd6]
- Updated dependencies [307039b]
- Updated dependencies [4aac26d]
- Updated dependencies [a2ed74b]
- Updated dependencies [a6ed936]
- Updated dependencies [333d301]
- Updated dependencies [14f1f1d]
- Updated dependencies [18d2065]
- Updated dependencies [6d6123e]
- Updated dependencies [97bd6c5]
- Updated dependencies [8417976]
- Updated dependencies [1f6c43e]
- Updated dependencies [7157ad5]
- Updated dependencies [2efef6f]
- Updated dependencies [0aefd9b]
- Updated dependencies [0aefd9b]
- Updated dependencies [9568c6b]
- Updated dependencies [7e5cfb7]
- Updated dependencies [75af64a]
- Updated dependencies [fa5a3f8]
- Updated dependencies [69525ad]
- Updated dependencies [8a3890b]
- Updated dependencies [d31f681]
- Updated dependencies [e69435f]
- Updated dependencies [bfa9901]
- Updated dependencies [49f4d70]
- Updated dependencies [fcff831]
- Updated dependencies [455fc81]
- Updated dependencies [554e4e9]
- Updated dependencies [6a50004]
- Updated dependencies [f8a6dd7]
- Updated dependencies [9ce7978]
- Updated dependencies [e96920a]
- Updated dependencies [d60e2c8]
- Updated dependencies [e8d9b32]
  - @aparte/core@0.2.0-alpha.0
