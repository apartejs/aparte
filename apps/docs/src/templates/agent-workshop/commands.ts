/**
 * The shell of the example: what a line typed in Terminal does, and what the agent's `run_command`
 * runs. The commands are few, and each does what it says to the files in memory. In your app, `run`
 * sends the line to a real shell.
 */
import { diffTexts, formatUnifiedDiff } from '@aparte/plugin-diff';
import type { AparteShellEnd, AparteShellRun } from '@aparte/plugin-terminal';
import { reducedMotion } from '../runtime';
import { HOME, type Project } from './project';
import { runTests } from './sandbox';

/** What a new shell says first. */
export const GREETING = 'This shell runs in your browser, on the files of the example. Type help for what it knows.\n';

const HELP = `  ls [-la] [folder]      what is in a folder
  cd <folder>, pwd       move, and say where you are
  cat <file>             read a file
  git status, git diff   what changed on the branch
  pnpm test [file]       run the tests
  pnpm dev               the page, on http://localhost:5173
  clear                  empty the screen
`;

const ink = (code: number, text: string): string => `\u001b[${code}m${text}\u001b[39m`;
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, reducedMotion() ? 0 : ms));

/** `../tests` seen from `~/spanwise/src`, as a path of the repository: `tests`. `null`: outside of it. */
function within(cwd: string, to: string): string | null {
    const at = to.startsWith('~') || to.startsWith('/') ? [] : cwd.slice(HOME.length).split('/').filter(Boolean);
    const rest = to.startsWith(HOME) ? to.slice(HOME.length) : to.replace(/^[~/]+/, '');
    for (const part of rest.split('/')) {
        if (part === '..') {
            if (at.length === 0) return null;
            at.pop();
        } else if (part && part !== '.') at.push(part);
    }
    return at.join('/');
}

interface Entry { name: string; folder: boolean; size: number }

export function createRun(project: Project): AparteShellRun {
    const { files } = project;
    const isFolder = (path: string): boolean => path === '' || [...files.keys()].some((file) => file.startsWith(`${path}/`));

    function list(folder: string): Entry[] {
        const seen = new Map<string, Entry>();
        for (const [path, content] of files) {
            if (folder && !path.startsWith(`${folder}/`)) continue;
            const [name = '', ...rest] = path.slice(folder ? folder.length + 1 : 0).split('/');
            const entry = seen.get(name) ?? { name, folder: rest.length > 0, size: 0 };
            entry.size += content.length;
            seen.set(name, entry);
        }
        return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
    }

    function git(what: string | undefined, write: (text: string) => void): AparteShellEnd {
        const changes = project.changes();
        if (what === 'status') {
            write('On branch fix/decimal-hours\n');
            if (changes.length === 0) write('nothing to commit, working tree clean\n');
            else write(`Changes not staged for commit:\n${changes.map(({ path }) => `\t${ink(31, `modified:   ${path}`)}\n`).join('')}`);
            return {};
        }
        if (what === 'diff') {
            const inked = (row: string): string => (
                /^(---|\+\+\+)/.test(row) ? `\u001b[1m${row}\u001b[22m` : row.startsWith('@@') ? ink(36, row)
                : row.startsWith('+') ? ink(32, row) : row.startsWith('-') ? ink(31, row) : row);
            for (const { path, before, after } of changes) {
                write(`${formatUnifiedDiff(diffTexts(before, after, { path })).trimEnd().split('\n').map(inked).join('\n')}\n`);
            }
            return {};
        }
        write('git: only status and diff run here\n');
        return { exitCode: 1 };
    }

    async function test(only: string | undefined, write: (text: string) => void, signal: AbortSignal): Promise<AparteShellEnd> {
        const { output, exitCode } = await runTests(files, only);
        // As a process hands its lines over, one after the other.
        for (const row of output.split('\n')) {
            if (signal.aborted) return { exitCode: 130 };
            write(`${row}\n`);
            await pause(25);
        }
        return { exitCode };
    }

    /** The dev server: it runs until it is stopped. */
    async function dev(write: (text: string) => void, signal: AbortSignal): Promise<AparteShellEnd> {
        await pause(350);
        if (signal.aborted) return { exitCode: 130 };
        const { port, stop } = project.serve();
        for (let taken = 5173; taken < port; taken++) write(`Port ${taken} is in use, trying another one...\n`);
        write(`\n  ${ink(32, '\u001b[1mVITE\u001b[22m v7.0.0')}  ready in 214 ms\n\n  ${ink(32, '➜')}  Local:   ${ink(36, `http://localhost:\u001b[1m${port}\u001b[22m/`)}\n\n`);
        const unwatch = project.watch((what) => {
            if (what === 'files') write(`${ink(90, new Date().toLocaleTimeString('en-GB'))} ${ink(36, '[vite]')} page reload\n`);
        });
        await new Promise<void>((done) => signal.addEventListener('abort', () => done(), { once: true }));
        unwatch();
        stop();
        return {};
    }

    return async (line, { write, signal, cwd }): Promise<AparteShellEnd> => {
        const [name = '', ...args] = line.trim().split(/\s+/);
        const flags = args.filter((arg) => arg.startsWith('-'));
        const words = args.filter((arg) => !arg.startsWith('-'));
        const fail = (text: string, exitCode = 1): AparteShellEnd => {
            write(`${text}\n`);
            return { exitCode };
        };

        switch (name) {
            case 'help':
                write(HELP);
                return {};
            case 'pwd':
                write(`${cwd}\n`);
                return {};
            case 'cd': {
                const to = within(cwd, words[0] ?? '~');
                if (to === null || !isFolder(to)) return fail(`cd: no such file or directory: ${words[0]}`);
                return { cwd: to ? `${HOME}/${to}` : HOME };
            }
            case 'ls': {
                const at = within(cwd, words[0] ?? '.');
                if (at !== null && files.has(at)) {
                    write(`${words[0]}\n`);
                    return {};
                }
                if (at === null || !isFolder(at)) return fail(`ls: ${words[0]}: No such file or directory`);
                const entries = list(at);
                const shown = (entry: Entry): string => (entry.folder ? ink(34, `${entry.name}/`) : entry.name);
                write(flags.some((flag) => flag.includes('l'))
                    ? entries.map((entry) => `${entry.folder ? 'drwxr-xr-x' : '-rw-r--r--'} ${String(entry.size).padStart(6)} ${shown(entry)}\n`).join('')
                    : `${entries.map(shown).join('  ')}\n`);
                return {};
            }
            case 'cat': {
                if (!words[0]) return fail('cat: name a file, such as cat src/parse.js');
                const at = within(cwd, words[0]);
                const content = at === null ? undefined : files.get(at);
                if (content === undefined) return fail(`cat: ${words[0]}: ${at !== null && isFolder(at) ? 'Is a directory' : 'No such file or directory'}`);
                write(content);
                return {};
            }
            case 'git':
                return git(words[0], write);
            case 'pnpm':
            case 'npm': {
                const script = words[0] === 'run' ? words[1] : words[0];
                const rest = words.slice(words[0] === 'run' ? 2 : 1);
                if (script === 'test') return test(rest[0], write, signal);
                if (script === 'dev') return dev(write, signal);
                return fail(`${name}: "${script ?? ''}" does not run here. This project has ${name} test and ${name} dev.`);
            }
            default:
                return fail(`${name}: command not found. Type help for what runs here.`, 127);
        }
    };
}
