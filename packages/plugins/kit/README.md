# @aparte/kit

The look of [aparté](https://github.com/apartejs/aparte), as a package of its own. It is the 2.0's address for it,
open in the last 1.x so that an app can write the lines today.

```bash
npm install @aparte/kit @aparte/core
```

```ts
import '@aparte/kit/styles.css';
import { setupAparteKit } from '@aparte/kit';

setupAparteKit();
```

**In 1.x nothing moves.** `@aparte/core` still draws the look and defines every element. The sheet is core's own, whole:
load it in place of `@aparte/core/styles.css`, not beside it. `setupAparteKit()` does nothing yet, and the page keeps
working if you forget it. In 2.0 it is the line that gives the chat aparté's look.

The four elements that leave core in 2.0 have their names here already: `AparteSelect`, `AparteOption`,
`AparteOptgroup`, `AparteProgressSpinner`, their types, and what a framework makes a component from
(`selectElement`, `optionElement`, `optgroupElement`, `progressSpinnerElement`).

```tsx
import { optionElement, selectElement } from '@aparte/kit';
import { createAparteElement } from '@aparte/react';

const Select = createAparteElement(selectElement);
const Option = createAparteElement(optionElement);
```

2.0 looks different. To keep the look you have, write these two lines now, which change nothing in 1.x:

```ts
import '@aparte/kit/skins/classic.css';
```

```html
<html data-aparte-skin="classic">
```

The whole list is in [Get ready for 2.0](https://apartejs.dev/guides/upgrading/#get-ready-for-20).

## License

MIT
