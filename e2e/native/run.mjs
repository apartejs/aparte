/*
 * run.mjs — the example's Expo app, as an app that installs aparté from npm has it.
 *
 *   pnpm build
 *   node e2e/native/run.mjs
 *
 * An app of its own, outside the workspace: installed from its own lockfile, on the oldest Expo the
 * package takes, aparté's packages packed and unpacked in it as npm would. It is `apps/examples/expo`,
 * copied here. It type-checks, `expo export` makes it for iOS and Android, then its chat is bundled by
 * its Metro for each platform and run on a phone's globals: a tool waits for a yes, the app is killed,
 * opened again, the question is still there, and the tool runs once (`turn.ts`, `story.ts`).
 *
 * Last, what aparté costs: the bytecode of the app, less that of the same app without it (`base.tsx`).
 *
 * Nothing here runs on a phone or in Hermes. React Native without Expo has no `Response` and no
 * `ReadableStream`, and is not supported.
 */
import assert from 'node:assert/strict';
import { execFileSync, execSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';

const app = import.meta.dirname;
const root = path.resolve(app, '../..');
const env = { ...process.env, CI: '1', EXPO_NO_TELEMETRY: '1', EXPO_OFFLINE: '1' };
const run = (command, cwd = app) => execSync(command, { cwd, env, stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true });
const step = (name) => console.log(`\n[native] ${name}`);

/**
 * What the chat may add to the app, in bytes of compressed Hermes bytecode, on Android. It rises in a
 * commit of its own. Metro takes a module whole: of the 302,000 measured on 24 December 2026, some
 * 240,000 are `@aparte/core/logic` and the engine, 29,000 the two providers of the example, the rest the
 * screen. The first were 212,000 that morning: 19,000 came with the corrections of the review of `next`,
 * 9,000 with the tables of Unicode that find the characters nobody sees in an approval. The day after it
 * was 306,000, for what `next` corrected again in the conversations.
 */
const CEILING = 327_680;
/** What the app installs of aparté: the example's packages, and the engine core stands on. */
const PACKAGES = {
    'core': 'packages/core', 'engine': 'packages/engine', 'react-native': 'packages/wrappers/react-native',
    'provider-openai-compat': 'packages/providers/ai/openai-compat', 'provider-scenario': 'packages/providers/ai/scenario',
};

step('install the app, from its own lockfile');
run('pnpm install --ignore-workspace --frozen-lockfile');

step('put aparté in it, as published');
const packs = mkdtempSync(path.join(tmpdir(), 'aparte-native-'));
try {
    for (const [name, dir] of Object.entries(PACKAGES)) {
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

step("take the example's app");
for (const file of ['App.tsx', 'config.ts']) copyFileSync(path.join(root, 'apps/examples/expo', file), path.join(app, file));

step('type-check it');
run('pnpm exec tsc --noEmit');

step('export it for iOS and Android');
run('pnpm exec expo export --platform android --platform ios --output-dir dist');

for (const platform of ['android', 'ios']) {
    step(`play its chat, ${platform}`);
    const told = JSON.parse(execFileSync(process.execPath, ['turn.mjs', platform], { cwd: app, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true }));
    assert.deepEqual(told.turn, {
        asked: 'saved', taken: true, ran: 1, requests: [1, 3], roles: ['user', 'assistant'], reply: ['resolved', 'Done: paid'],
    });
    assert.deepEqual(told.story, {
        stopped: { status: 'idle', interrupted: 'user', text: ['Start. '] },
        retried: { versions: { index: 1, count: 2 }, before: { index: 0, count: 2 } },
        killed: { origin: 'saved', taken: true, ran: 1, reply: ['Let me look.', 'resolved', 'It is **14 °C** in Lille.'], onDisk: true },
    });
    assert.deepEqual(told.pages, [], 'the app carries what draws a page');
    assert.ok(told.aparte > 60, 'too few modules of aparté were read: this check is blind');
    // The two replies that fail on purpose are said on the console, and nothing else is.
    assert.deepEqual(told.said, Array(2).fill('[aparte] A turn failed (UNKNOWN_ERROR): The server is unavailable'));
    console.log(`ok   ${JSON.stringify(told.story.killed)}`);
}

step('weigh it, android');
const weigh = (entry) => {
    const out = path.join('dist', `${entry}.hbc`);
    run(`pnpm exec expo export:embed --entry-file ${entry} --platform android --dev false --minify true --bytecode true --bundle-output ${out}`);
    return gzipSync(readFileSync(path.join(app, out)), { level: 9 }).length;
};
const [ours, without] = [weigh('index.ts'), weigh('base.tsx')];
console.log(`the app ${ours} bytes, the same without aparté ${without}: aparté costs ${ours - without}, and may cost ${CEILING}.`);
assert.ok(ours - without > 50_000, 'aparté weighs next to nothing: this measure is blind');
assert.ok(ours - without <= CEILING, `aparté costs ${ours - without - CEILING} bytes more than it may`);
