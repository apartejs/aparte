---
'@aparte/kit': patch
---

With several providers, a model is picked with the keyboard alone. Nothing to change in your code.

In aparté's look the models of each provider start folded, and a group only opened on a press of its heading: the arrows had nowhere to go. Opening the list now opens the group of the model in use, and an arrow that reaches the end opens the others. Each opening fires `aparte-optgroup-toggle`, as a press does.

A click elsewhere on the page no longer unfolds the groups, and `aparte-select-close` is fired only by a list that was open.
