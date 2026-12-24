/*
 * run.mjs — a whole turn in an Expo app, as an app that installs aparté from npm has it.
 *
 *   pnpm build
 *   node e2e/native/run.mjs
 *
 * An app of its own, outside the workspace: installed from its own lockfile, aparté's packages packed and
 * unpacked in it as npm would. It type-checks, `expo export` makes it for iOS and Android, then the turn
 * (`turn.ts`) is bundled by its Metro for each platform and run on a phone's globals: a tool waits for a
 * yes, the app is killed, opened again, the question is still there, and the tool runs once.
 *
 * Nothing here runs on a phone or in Hermes. React Native without Expo has no `Response` and no
 * `ReadableStream`, and is not supported.
 */
import assert from 'node:assert/strict';
import { execFileSync, execSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const app = import.meta.dirname;
const root = path.resolve(app, '../..');
const env = { ...process.env, CI: '1', EXPO_NO_TELEMETRY: '1', EXPO_OFFLINE: '1' };
const run = (command, cwd = app) => execSync(command, { cwd, env, stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true });
const step = (name) => console.log(`\n[native] ${name}`);

step('install the app, from its own lockfile');
run('pnpm install --ignore-workspace --frozen-lockfile');

step('put aparté in it, as published');
const packs = mkdtempSync(path.join(tmpdir(), 'aparte-native-'));
try {
    for (const [name, dir] of [['core', 'packages/core'], ['engine', 'packages/engine'], ['provider-openai-compat', 'packages/providers/ai/openai-compat']]) {
        const from = path.join(packs, name);
        mkdirSync(from);
        execSync(`pnpm pack --pack-destination "${from}"`, { cwd: path.join(root, dir), stdio: 'ignore', windowsHide: true });
        const to = path.join(app, 'node_modules/@aparte', name);
        rmSync(to, { recursive: true, force: true });
        mkdirSync(to, { recursive: true });
        // By its standard input: the `tar` of Git for Windows reads `C:` as the name of a host.
        execFileSync('tar', ['-xzf', '-', '--strip-components=1'], { cwd: to, input: readFileSync(path.join(from, readdirSync(from)[0])), windowsHide: true });
    }
} finally {
    rmSync(packs, { recursive: true, force: true });
}

step('type-check it');
run('pnpm exec tsc --noEmit');

step('export it for iOS and Android');
run('pnpm exec expo export --platform all --output-dir dist');

for (const platform of ['android', 'ios']) {
    step(`play the turn, ${platform}`);
    const told = JSON.parse(execFileSync(process.execPath, ['play.mjs', platform], { cwd: app, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true }));
    assert.deepEqual(told.turn, {
        asked: 'saved', taken: true, ran: 1, requests: [1, 3], roles: ['user', 'assistant'], reply: ['resolved', 'Done: paid'],
    });
    assert.deepEqual(told.pages, [], 'the bundle carries what draws a page');
    assert.ok(told.aparte > 20, 'no module of aparté was read: this check is blind');
    assert.deepEqual(told.said, []);
    console.log(`ok   ${JSON.stringify(told.turn)}`);
}
