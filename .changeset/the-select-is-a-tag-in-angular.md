---
'@aparte/angular': minor
---

`AparteSelectDirective`, `AparteOptionDirective`, `AparteOptgroupDirective` and `AparteProgressSpinnerDirective` are deprecated: write the tag, with `CUSTOM_ELEMENTS_SCHEMA`. They leave in 2.0.

Rewrite the bindings, which the compiler no longer checks: `[searchable]="on"` is `[attr.searchable]="on ? '' : null"`, and `(selectChange)="pick($event.value)"` is `(aparte-select-change)="pick($event.detail.value)"`. `APARTE_ELEMENT_DIRECTIVES` holds the four today, and no longer will: a template that uses these tags through it changes too.
