/**
 * An app's tests run on Node, where `@aparte/kit` and `@aparte/core` give the entry without elements, so they alias both to
 * `/browser`. The alias stops at the app's files: what a package imports, Node resolves. The kit's `/browser` names core's by itself.
 * Run after a build.
 *
 * @vitest-environment jsdom
 */
import { expect, it } from 'vitest';
import manifest from '../../packages/plugins/kit/package.json';

/** From this folder: a path the runner resolves as it does an app's. */
const built = (path: string): Promise<Record<string, unknown>> => import(/* @vite-ignore */ `../../packages/${path}`);

it('the four classes of @aparte/kit/browser are there, and are those of the page\'s elements', async () => {
    const kit = await built(`plugins/kit/${manifest.exports['./browser'].default.slice(2)}`);
    const core = await built('core/dist/index.js');
    for (const name of ['AparteSelect', 'AparteOption', 'AparteOptgroup', 'AparteProgressSpinner']) {
        expect(kit[name], name).toBeTypeOf('function');
        expect(kit[name], name).toBe(core[name]);
    }
    expect(document.createElement('aparte-select')).toBeInstanceOf(kit.AparteSelect as typeof HTMLElement);
    // Not one name less than the package's own entry.
    expect(Object.keys(kit).sort()).toEqual(Object.keys(await built('plugins/kit/dist/index.js')).sort());
});
