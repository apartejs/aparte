---
'@aparte/react': minor
'@aparte/vue': minor
'@aparte/svelte': minor
'@aparte/angular': minor
'@aparte/core': minor
'@aparte/plugin-ask-user': patch
'@aparte/plugin-approval': minor
'@aparte/plugin-compaction': minor
---

**Give a chat a session of your own: `<AparteChat session={session}>`, and make one with `useChatSession` (React, Vue), `createAparteSession` (Svelte 5) or `injectChatSession` (Angular).**

The session answers in place of an `AparteClient`, and lives as long as the component. `useSessionSnapshot` and `useChatMessage` (and their Svelte and Angular counterparts) read one to draw the chat yourself, without drawing it again while a text arrives.

A tool, a compactor and an observer of runs are handed the chat's `session` once your app holds one. `setupApproval` and `setupCompaction` take an `AparteLogicConfig`, for a chat with no page.

A summary being written when the person opens another conversation is written in the one it was asked for; it was lost.
