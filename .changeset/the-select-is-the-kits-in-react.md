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

The props, the callbacks and the ref are the same. The two others are `optgroupElement` and `progressSpinnerElement`.
