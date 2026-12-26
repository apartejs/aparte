---
'@aparte/core': patch
---

The "⋯" of a conversation is named after it: "Conversation actions: Trip to Lisbon". Change a test that asks for the exact name "Conversation actions".

A screen reader read the same name on every row. The words before the title are still the locale's `conversationActions`, and a search by part of the name, `getByRole('button', { name: 'Conversation actions' })`, finds it as before.
