/**
 * ES2024 where the runtime has the `v` flag, ES2018 where it has not — never the ES2025 that
 * the engine's own `auto` picks on a current V8. Measured on Node 24: on ES2025, eight grammars
 * (vb, pascal, powershell…) split a token differently once the page has coloured a few dozen
 * other languages, and the difference goes away when V8 runs every regex in one tier
 * (`--regexp-interpret-all`, `--no-regexp-tier-up`). On ES2024 all 235 come out as Oniguruma
 * colours them, in a fresh highlighter and in one that has rendered them all.
 */
export function regexTarget(): 'ES2024' | 'ES2018' {
    try {
        new RegExp('', 'v');
        return 'ES2024';
    } catch {
        return 'ES2018';
    }
}
