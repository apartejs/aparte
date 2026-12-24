---
'@aparte/core': minor
'@aparte/plugin-chartjs': major
'@aparte/plugin-echarts': major
'@aparte/plugin-mermaid': major
---

Charts and diagrams take one palette: a series has the same colour in Chart.js, in ECharts and in Mermaid, by day and by night. The first is still `--aparte-primary`; the ones after it are new. A colour you set in a chart's own config wins, as before.

`SERIES_HUES` has new values, `ECHARTS_SERIES_HUES` holds the same eight, and `echartsPalette()` returns the list Chart.js uses. `@aparte/core/drawing` exports `seriesPalette(primary, dark)`, `SERIES_HUES`, `SERIES_HUES_DARK` and `flat(color, ground)` for a renderer of your own.

A chart is also drawn more simply: solid bars, a grid for the values alone, the title and the legend at the start, figures in the slices of a Chart.js pie, and an entrance of 480 ms (`options.animation` in Chart.js, `animationDuration` in ECharts, change it). A diagram has boxes with one edge and one corner, words at 14px, and scrolls once it would be drawn at less than three quarters of its size.
