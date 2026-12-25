/** `probe.ts` made into one file by the app's own Metro, for one platform, and run: prints what the turn says. */
import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import vm from 'node:vm';
import { reactNative } from '../../scripts/react-native-globals.mjs';

const require = createRequire(import.meta.url);
process.env.NODE_ENV = process.env.BABEL_ENV = 'production';
const [, , platform] = process.argv;
const app = import.meta.dirname;
// Under the app's own Expo: Metro is no dependency of the app.
const expo = realpathSync(path.join(app, 'node_modules/expo'));
const { getDefaultConfig } = require(path.join(expo, 'metro-config'));
const Metro = require(realpathSync(path.join(realpathSync(path.join(expo, '../@expo/metro')), '../../metro')));

/** What a phone must not carry: what draws a page, and the page's config. The roles are data, but for those that mount. */
const PAGE_ONLY = /@aparte[\\/]core[\\/]dist[\\/](renderers|components|host|roles[\\/](?!(contract|fill|filter)\.js))|aparte-config\.js$/;

const base = getDefaultConfig(app);
const bundle = async (entry) => {
    const carried = [];
    const config = await Metro.loadConfig({ cwd: app, resetCache: false }, {
        ...base, reporter: { update() { /* quiet */ } }, maxWorkers: 2,
        serializer: {
            getPolyfills: () => [], getModulesRunBeforeMainModule: () => [], polyfillModuleNames: [], customSerializer: null,
            createModuleIdFactory: base.serializer.createModuleIdFactory, getRunModuleStatement: (id) => `__r(${id});`,
            processModuleFilter: (module) => { carried.push(module.path); return true; }, isThirdPartyModule: () => false,
        },
    });
    const { code } = await Metro.runBuild(config, {
        entry, platform, dev: false, minify: true, unstable_transformProfile: 'hermes-stable', customTransformOptions: { engine: 'hermes' },
    });
    return { code, carried };
};

// The app as it ships, screen included, is what must carry no page.
const whole = await bundle('index.ts');
const pages = [...new Set(whole.carried.filter((file) => PAGE_ONLY.test(file)).map((file) => path.basename(file)))];
if (/\bcustomElements\b|\bdocument\.createElement\b/.test(whole.code)) pages.push('a call to the DOM');

const { code } = await bundle('probe.ts');
const context = reactNative('expo');
vm.runInContext(code, context);
const told = JSON.parse(await Promise.race([
    vm.runInContext('__PROOF()', context),
    new Promise((_, fail) => { setTimeout(() => fail(new Error('the turn never ended')), 20_000); }),
]));
process.stdout.write(JSON.stringify({ ...told, said: context.warnings, pages, aparte: whole.carried.filter((file) => /@aparte/.test(file)).length }));
process.exit(0);
