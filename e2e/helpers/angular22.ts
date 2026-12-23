/**
 * Whether this machine's Node can run the Angular 22 projects.
 *
 * Angular 22's CLI refuses to start on an older Node than the ones it names (24.14 is one), while
 * everything else here runs on it. So the two projects are left out there, and the run says so,
 * rather than the whole suite failing to boot. Never under CI: a runner whose Node is too old must
 * fail on the CLI's own message, not pass without them.
 *
 * Asked of the installed CLI, so the versions are not copied here.
 */
import { createRequire } from 'node:module';

interface CliNodeCheck {
    SUPPORTED_NODE_VERSIONS: string;
    isNodeVersionSupported(): boolean;
    isNodeVersionRunnable(): boolean;
}

export function canRunAngular22(): boolean {
    if (process.env.CI) return true;
    const cli = createRequire(import.meta.url)(
        '../../apps/examples/angular22/node_modules/@angular/cli/bin/version.js',
    ) as CliNodeCheck;
    if (cli.isNodeVersionSupported() || cli.isNodeVersionRunnable()) return true;
    // The config is read again by every worker; say it once.
    if (process.env.TEST_WORKER_INDEX === undefined) {
        console.warn(
            `\n[e2e] The Angular 22 projects are left out: its CLI takes Node ${cli.SUPPORTED_NODE_VERSIONS},`
            + `\n      and this is ${process.version}. CI runs them.\n`,
        );
    }
    return false;
}
