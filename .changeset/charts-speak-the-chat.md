---
'@aparte/plugin-chartjs': patch
'@aparte/plugin-echarts': minor
---

Chart.js draws its words in the chat's font, and an ECharts candlestick shows a rise in green and a fall in red. No code changes.

- Chart.js: titles, legends, axes and tooltips were in Helvetica or Arial, whatever `--aparte-font-family` said. A font your config sets still wins, on one text or on the whole chart (`options.font`); one set for the page in `Chart.defaults.font` gives way to the chat's.
- ECharts: its own candlestick is the Chinese market's, where a rise is red. The bodies now take `--aparte-success` and `--aparte-error`; an `itemStyle` in your option still wins. `EChartsTokens` has two optional fields more, `success` and `error`: without them, `echartsTheme(tokens)` leaves the candlestick to ECharts.
