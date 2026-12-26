---
'@aparte/react': minor
---

The components `AparteSelect`, `AparteOption`, `AparteOptgroup` and `AparteProgressSpinner` are deprecated: make them from `@aparte/kit`. They leave in 2.0.

```tsx
import { optionElement, selectElement } from '@aparte/kit';
import { createAparteElement } from '@aparte/react';

const Select = createAparteElement(selectElement);
const Option = createAparteElement(optionElement);
```

The props and the callbacks are the same. The ref is typed `HTMLElement`: write `useRef<AparteSelect>(null)`, with the type from `@aparte/kit`, to read `value` on it. The two others are `optgroupElement` and `progressSpinnerElement`, and the types `AparteSelectProps`, `AparteOptionProps`, `AparteOptgroupProps` and `AparteProgressSpinnerProps` leave with their components.
