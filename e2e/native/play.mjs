/** `probe.ts` made into one file by the app's own Metro, for one platform, and run: prints what the turn says. */
import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import vm from 'node:vm';
import { phone } from './globals.mjs';

process.env.NODE_ENV = process.env.BABEL_ENV = 'production';
const [, , platform] = process.argv;
const app = import.meta.dirname;
const require = createRequire(import.meta.url);
// Under the app's own Expo: Metro is no dependency of the app.
const expo = realpathSync(path.join(app, 'node_modules/expo'));
const { getDefaultConfig } = require(path.join(expo, 'metro-config'));
const Metro = require(realpathSync(path.join(realpathSync(path.join(expo, '../@expo/metro')), '../../metro')));

/** What a phone must not carry: what draws, and the page's config. */
// Of the roles, three files know no page: what a role is asked (`contract`), its data (`fill`, `filter`).
const PAGE_ONLY = /@aparte[\\/]core[\\/]dist[\\/](?:(?:renderers|components|host)[\\/]|roles[\\/](?!(?:contract|fill|filter)\.js$))|aparte-config\.js$/;

(async () => {
    const base = getDefaultConfig(app);
    const carried = [];
    const config = await Metro.loadConfig({ cwd: app, resetCache: true }, {
        ...base, reporter: { update() { /* quiet */ } }, maxWorkers: 2,
        serializer: {
            getPolyfills: () => [], getModulesRunBeforeMainModule: () => [], polyfillModuleNames: [], customSerializer: null,
            createModuleIdFactory: base.serializer.createModuleIdFactory, getRunModuleStatement: (id) => `__r(${id});`,
            processModuleFilter: (module) => { carried.push(module.path); return true; }, isThirdPartyModule: () => false,
        },
    });
    const { code } = await Metro.runBuild(config, {
        entry: 'probe.ts', platform, dev: false, minify: true, unstable_transformProfile: 'hermes-stable', customTransformOptions: { engine: 'hermes' },
    });
    const { context, said } = phone();
    vm.runInContext(code, context);
    const turn = await Promise.race([
        vm.runInContext('__PROOF()', context),
        new Promise((_, fail) => { setTimeout(() => fail(new Error('the turn never ended')), 10_000); }),
    ]);
    const pages = [...new Set(carried.filter((file) => PAGE_ONLY.test(file)))].map((file) => path.basename(file));
    process.stdout.write(JSON.stringify({ turn: JSON.parse(turn), said, pages, aparte: carried.filter((file) => /@aparte/.test(file)).length }));
    process.exit(0);
})().catch((error) => { console.error(error); process.exit(1); });
