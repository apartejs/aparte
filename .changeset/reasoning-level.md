---
'@aparte/core': minor
'@aparte/plugin-model-selector': minor
'@aparte/provider-openai-compat': minor
'@aparte/provider-ai-sdk': minor
---

A model can declare the reasoning levels it takes (`AparteAIModel.reasoning`), `<aparte-reasoning-selector>` lets a person pick one, and openai-compat and ai-sdk send it; nothing changes for a model that declares none.

- **Any level the model's API takes.** A level is an effort word (`'low'`, `'xhigh'`, `'max'`, a word a server defines) or a token budget (`8192`), with the label you choose. Core never reads it: it compares it to the declared values, so a word it has never heard of passes as it is.
- **Sent only where it is declared.** The level picked goes into the config (`AparteModelConfig.reasoning`); a turn puts it on the request (`AparteChatRequest.reasoning`) only when that turn's model declares it, so a level picked for one model never reaches another. `AparteConfig.getModel(providerId, modelId)` finds the model a turn runs on.
- **`<aparte-reasoning-selector>`** (`@aparte/plugin-model-selector`) lists the selected model's levels and is absent for a model that declares none. It shows the model's `default` until a level is picked, and follows the composer's `disabled`.
- **openai-compat** writes the level as `reasoning_effort`; the `OPENROUTER` preset writes `reasoning: { effort }` or `reasoning: { max_tokens }`; the new `reasoning` option writes it for any other server, and a level it returns `undefined` for is written as `reasoning_effort`. A level is written only when the provider's own `models` declares it, which bounds what a page can ask of a server behind `createAparteChatHandler`. `fetchModels` keeps the levels declared for an id.
- **ai-sdk** hands an effort word to the SDK's own `reasoning` setting; the new `reasoning` option writes what the SDK does not take (a token budget, usually as `providerOptions`, typed `AiSdkReasoningSettings`), and a level it returns `undefined` for goes the default way.
- **The config announces levels that arrive** with a fetched list, so a picker mounted before a local server answered still appears.
- **A reply goes on at the level it ran at.** The level is recorded on the reply (`AparteMessage.model.reasoning`, beside its temperature), and Continue and a pause resumed after a reload send that level, not the one picked since.
