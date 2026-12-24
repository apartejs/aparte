---
'@aparte/engine': major
'@aparte/core': major
'@aparte/provider-openai-compat': patch
'@aparte/locales': minor
---

A reply may take 25 steps, where it was 10, and ends on the model's own word instead of an error.

At `maxTurns` the model is asked for one last answer, with no tool: what is done, what is left. Then a quiet line says
`Paused after 25 steps. Write to go on.` The same step three times in a row, with the same results, ends the same way,
sooner (`turnsRepeating`), unless one of its tools has a `maxTurns` of its own: a tool the model asks until some work
ends (`job_status`) needs one. `turn-limit-exceeded` carries `reason: 'repeat'` there.

`maxTurnsReached` has new words in every language. A renderer set with `setErrorRenderer` still receives
`MAX_TURNS_EXCEEDED`. On a server you pay for, `createAparteAgentHandler({ maxTurns: 10 })` keeps the old limit.
