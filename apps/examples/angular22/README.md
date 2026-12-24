# Angular 22 example

The same app as [`../angular`](../angular), its very sources, compiled by **Angular 22**
instead of 21. This folder holds no code: `angular.json` and the tsconfigs point at
`../angular/src`. Read that one to learn from; this one is a test bench.

It holds one claim: `@aparte/angular`, compiled once on Angular 21, runs on the newest major
its peer range accepts. The browser suite gives it every spec the Angular 21 app gets, and
`e2e/ssr/angular22` does the same for a server render.

```bash
pnpm --filter @aparte-workspace/example-angular22 dev
E2E_ONLY=angular22 pnpm e2e
```

- **Node 22.22.3+, 24.15+ or 26+.** Angular 22's CLI refuses any other. `pnpm e2e` leaves this
  app out there and says so; CI always runs it. That is also why there is no `build` script:
  `pnpm build` must run on any Node the repo takes.
- **Root imports only in the shared sources**: `@angular/core`, not `@angular/common/http`.
  The `paths` of `tsconfig.json` send `@angular/*` to this folder's Angular, and a subpath has
  no folder to be sent to: it would resolve to the Angular 21 beside the sources, and the page
  would run two of them. A file that needs one is written here instead
  (`e2e/ssr/angular22/src/server.ts` is).
