---
'@aparte/plugin-artifacts': patch
'@aparte/plugin-cards': patch
'@aparte/plugin-chartjs': patch
'@aparte/plugin-diff': patch
'@aparte/plugin-subagents': patch
'@aparte/plugin-terminal': patch
---

The plugins that bring their own style sheet are lighter: 20 KB less in `@aparte/plugin-cards`, 4.6 in `@aparte/plugin-artifacts`, about 1 in the others. The rules are the same.

The sheet travels in the JavaScript, as text no bundler minifies, and it went with its comments.
