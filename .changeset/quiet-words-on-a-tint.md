---
"@aparte/core": patch
"@aparte/plugin-diff": patch
"@aparte/kit": patch
---

The line above the messages that wait, and the bands of a diff, stand out a little more: they can be read with shadcn's colours, and others whose quiet text is as light. Nothing to change in your code; a new variable, `--aparte-tint-ink`, holds their colour.

They wrote with `--aparte-text-muted` on a tinted ground. An app chooses its quiet ink for its own background, and often it just reads there: shadcn's, on our tint, fell to 4.31 for the 4.5 a reader needs. The new variable is that ink with 15 % of the full one, and the `classic` skin keeps the old colour.
