---
'@aparte/core': patch
'@aparte/engine': patch
---

A failed tool call now keeps the facts its runner sends with the error: `tool-failed` takes an optional `structuredResult`, and the segment keeps it as `structuredResult`, as a resolved call does.

A tool display can then say why a call failed in the reader's language, from a code rather than from the sentence written for the model, which breaks the day it is reworded: `note: (segment) => segment.status === 'failed' ? reasons[segment.structuredResult.why] : ''`. A server loop of your own sends the facts on its `tool-failed` line; the tool display guide has the recipe under "Say why a call failed". A runner that sends none changes nothing.

The engine's docs no longer say that a `tool-failed` always ends the run. In aparté's own loop it does, since the handler threw; an agent running its own loop (an AG-UI agent, a server of yours) may report an error its model read and go on.

`createAparteAgentHandler` keeps them on the server with the error it already masks: a tool that relays another runner's failure sends the page `The tool failed.` and no facts, since those are the error's own words.
