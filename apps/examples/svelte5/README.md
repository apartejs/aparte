# Svelte example

The same app as [`../vanilla`](../vanilla), in **Svelte 5**: runes, snippets, and `<AparteChat>` from
`@aparte/svelte`.

`@aparte/svelte` ships its `.svelte` sources under the `svelte` export condition, so a consumer's own
compiler builds them, and this app is the one that does it here.

Run it like any other example, or let the browser suite do it:

```bash
pnpm --filter @aparte-workspace/example-svelte5 dev
E2E_ONLY=svelte5 pnpm e2e
```
