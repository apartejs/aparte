---
'@aparte/core': major
'@aparte/plugin-artifacts': major
'@aparte/plugin-diff': minor
---

A step of a reply is one quiet line of 32px: nothing to change, unless a rule of yours styles `.aparte-tool-*` or `.aparte-thinking-*`.

Reasoning, a tool and a folded turn start on the edge of the text, end with their chevron and hang what they fold under a thin rule. Two steps that follow each other are tied by a thread. A step that worked keeps its mark and no longer says "Done" on the screen (a screen reader still hears it); one that failed says so in the ink of an error. A call that opened a sub-agent has a glyph of its own, `subagent`.

Artifacts: the title, the tabs and the actions of a document are on one bar. `setupArtifacts({ open: 'line' })` makes a document one line in the reply, its type, its title and Open, for an app that shows it in a pane. A file the model made (a sheet, a PDF, a text) wears the chat's own colours: set `--aparte-art-file-icon-bg`, `-pdf` and `-docx` to give each type its own back.
