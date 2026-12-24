---
'@aparte/core': minor
'@aparte/kit': minor
'@aparte/plugin-chartjs': minor
'@aparte/plugin-echarts': minor
'@aparte/plugin-mermaid': minor
---

Name a look of your own with `data-aparte-skin`, on `<html>`, on the chat or on a box around it.

```css
[data-aparte-skin="ocean"] {
  --aparte-primary: #087ea4;
  --aparte-bg: #f4fafc;
}
```

What is worked out from your values follows them inside that element. A skin that is light alone stays light on a dark machine; what it leaves out follows the machine, and `data-aparte-theme` still forces either way. A toast wears the skin of the chat it speaks for. Charts and diagrams draw again when the skin changes.

`watchTheme()`, in the new entry `@aparte/core/drawing`, tells a renderer of yours that the look may have changed.
