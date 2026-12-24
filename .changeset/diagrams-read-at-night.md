---
'@aparte/plugin-mermaid': patch
---

Pies, Gantt charts, mind maps, timelines, kanban boards and git graphs are readable in a dark chat. No code changes.

Mermaid made their colours out of the chat's surfaces and darkened them for a dark page: slices and branches were black on near-black, a finished task was light grey under pale letters. They take eight fixed hues now, in both themes, each as strong as the chat's text still reads on it, and a Gantt chart's grid takes `--aparte-border`. A colour you set in `themeVariables`, or a rule in `themeCSS`, wins as before. If you set `primaryColor`, `secondaryColor` or `tertiaryColor`, for the chat or in one diagram's `%%{init}%%`, Mermaid makes the others from it as before, and nothing here applies.
