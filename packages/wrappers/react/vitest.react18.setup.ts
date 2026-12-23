/**
 * React 18 for what vitest does not transform: `react-dom` 18 and Testing Library `require('react')`
 * themselves, and next to them in `node_modules` that is the 19 this package develops with.
 */
import Module from 'node:module';

type Resolve = (request: string, ...rest: unknown[]) => string;
const loader = Module as unknown as { _resolveFilename: Resolve };
const resolveFilename = loader._resolveFilename;
const here = Module.createRequire(import.meta.url);

loader._resolveFilename = function (this: unknown, request, ...rest) {
    const [, name, path = ''] = /^(react|react-dom)(\/.*)?$/.exec(request) ?? [];
    return name ? here.resolve(`${name}-18${path}`) : resolveFilename.call(this, request, ...rest);
};
