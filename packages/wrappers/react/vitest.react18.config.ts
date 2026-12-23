import { defineConfig, mergeConfig } from 'vitest/config';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import main from './vitest.config.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const eighteen = (name: string) => resolve(__dirname, 'node_modules', name);

/**
 * The same suite on React 18, the other half of the peer range (`^18 || ^19`): `pnpm test:react18`.
 *
 * `react-18` and `react-dom-18` are aliases in devDependencies. The aliases below send the imports of
 * the source and of the tests to them; `vitest.react18.setup.ts` does it for the packages they load.
 */
export default mergeConfig(main, defineConfig({
    test: {
        name: '@aparte/react (18)',
        env: { APARTE_REACT: '18' },
        setupFiles: [resolve(__dirname, 'vitest.react18.setup.ts')],
    },
    resolve: {
        alias: [
            { find: /^react-dom(?=\/|$)/, replacement: eighteen('react-dom-18') },
            { find: /^react(?=\/|$)/, replacement: eighteen('react-18') },
        ],
    },
}));
