/**
 * The repository the agent works in: spanwise, a small timesheet whose durations are typed as people
 * say them ("1h 30m", "1.5h"). Its files live in memory and are what everything here runs: the page
 * the browser shows and the tests are built from them as they are (sandbox.ts), so a change to a file
 * changes both.
 *
 * The bug the agent is asked about, issue #42: `parse('1.5h')` returns one hour, because the amount
 * goes through `parseInt`, which stops at the decimal point. On the page, "1.5h" reads 60 min.
 */

export type Files = Map<string, string>;

const PARSE = `/**
 * parse() — a human duration ("1h 30m", "90s", "1.5h") to milliseconds.
 */
import { UNITS } from './units.js';

/** An amount and its unit, with optional space between: \`90s\`, \`1.5h\`, \`2 d\`. */
const TOKEN = /(\\d+(?:\\.\\d+)?)\\s*(ms|s|m|h|d)/g;

export function parse(input) {
    const text = input.trim().toLowerCase();
    if (text === '') throw new RangeError('Empty duration');

    let total = 0;
    const rest = text.replace(TOKEN, (_, amount, unit) => {
        total += parseInt(amount, 10) * UNITS[unit];
        return '';
    });

    if (rest.trim() !== '') throw new RangeError(\`Cannot read "\${input}"\`);
    return total;
}
`;

const FORMAT = `/**
 * format() — milliseconds to the shortest human form: 5_400_000 → "1h 30m".
 */
import { UNITS } from './units.js';

const ORDER = ['d', 'h', 'm', 's', 'ms'];

export function format(ms) {
    if (!Number.isFinite(ms) || ms < 0) throw new RangeError(\`Cannot format \${ms}\`);
    if (ms === 0) return '0s';

    const parts = [];
    let rest = ms;
    for (const unit of ORDER) {
        const count = Math.floor(rest / UNITS[unit]);
        if (count > 0) parts.push(\`\${count}\${unit}\`);
        rest -= count * UNITS[unit];
    }
    return parts.join(' ');
}
`;

const UNITS_FILE = `/** Milliseconds in one of each unit spanwise reads and writes. */
export const UNITS = {
    ms: 1,
    s: 1_000,
    m: 60_000,
    h: 3_600_000,
    d: 86_400_000,
};
`;

const PAGE = `/** The timesheet: what was done, how long it took as you would say it, and the day's total. */
import { format } from './format.js';
import { parse } from './parse.js';
import { UNITS } from './units.js';

const day = [
    { task: 'Client call', spent: '45m' },
    { task: 'Quarterly report', spent: '1.5h' },
    { task: 'Design review', spent: '1h 10m' },
];

const list = document.querySelector('ol');
const total = document.querySelector('output');
const bar = document.querySelector('.bar');
const form = document.querySelector('form');

/** A duration that cannot be read counts for nothing, and says so on its line. */
function read(spent) {
    try {
        return parse(spent);
    } catch {
        return null;
    }
}

function draw() {
    const times = day.map((entry) => read(entry.spent));
    const sum = times.reduce((all, ms) => all + (ms ?? 0), 0);
    total.textContent = format(sum);
    bar.replaceChildren(...times.map((ms) => {
        const part = document.createElement('i');
        part.style.flexGrow = String((ms ?? 0) / (sum || 1));
        return part;
    }));
    times.forEach((ms, i) => {
        const said = list.children[i].querySelector('span');
        said.textContent = ms === null ? 'not a duration' : \`\${Math.round(ms / UNITS.m)} min\`;
        said.classList.toggle('wrong', ms === null);
    });
}

function add(entry) {
    const row = document.createElement('li');
    const task = document.createElement('b');
    task.textContent = entry.task;
    const spent = document.createElement('input');
    spent.value = entry.spent;
    spent.setAttribute('aria-label', \`Time spent on \${entry.task}\`);
    spent.addEventListener('input', () => { entry.spent = spent.value; draw(); });
    row.append(task, spent, document.createElement('span'));
    list.append(row);
}

form.addEventListener('submit', (event) => {
    event.preventDefault();
    const { task, spent } = form.elements;
    if (!task.value.trim() || !spent.value.trim()) return;
    const entry = { task: task.value.trim(), spent: spent.value.trim() };
    day.push(entry);
    add(entry);
    draw();
    form.reset();
    task.focus();
});

day.forEach(add);
draw();
`;

const HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width">
    <title>Timesheet</title>
    <link rel="stylesheet" href="/style.css">
  </head>
  <body>
    <main>
      <header>
        <h1>Wednesday</h1>
        <output aria-label="Total"></output>
      </header>
      <div class="bar" aria-hidden="true"></div>
      <ol></ol>
      <form>
        <input name="task" aria-label="Task" placeholder="What did you work on?">
        <input name="spent" aria-label="Time spent" placeholder="1h 30m">
        <button>Add</button>
      </form>
    </main>
    <script type="module" src="/src/page.js"></script>
  </body>
</html>
`;

const STYLE = `:root {
    --ink: #17211c;
    --soft: #5c6861;
    --line: #dfe5e1;
    --paper: #f3f6f4;
    --lead: #14594a;
    font: 16px/1.5 ui-sans-serif, system-ui, sans-serif;
    color: var(--ink);
    background: var(--paper);
}

* { box-sizing: border-box; }
body { margin: 0; padding: clamp(1rem, 6vw, 3.5rem) 1rem; }

main {
    max-width: 34rem;
    margin: auto;
    padding: clamp(1.25rem, 5vw, 2.25rem);
    background: #fff;
    border-radius: 1rem;
    box-shadow: 0 1px 2px rgb(23 33 28 / .06), 0 12px 32px rgb(23 33 28 / .08);
}

header { display: flex; align-items: baseline; justify-content: space-between; gap: 1rem; }
h1 { margin: 0; font-size: 1.25rem; font-weight: 600; }
output { font-size: clamp(1.75rem, 8vw, 2.5rem); font-weight: 650; letter-spacing: -.03em; color: var(--lead); }

.bar { display: flex; gap: 3px; height: .625rem; margin: 1rem 0 1.25rem; }
.bar i { flex: 1 1 0; border-radius: 99px; background: var(--lead); transition: flex-grow .35s ease; }
.bar i:nth-child(3n + 2) { background: #e0a13a; }
.bar i:nth-child(3n) { background: #7fa99b; }

ol { margin: 0; padding: 0; list-style: none; }
li, form { display: grid; grid-template-columns: 1fr 6.5rem 6.5rem; align-items: center; gap: .75rem; border-top: 1px solid var(--line); }
li { padding: .625rem 0; }
li b { font-weight: 500; }
li span { color: var(--soft); text-align: end; font-variant-numeric: tabular-nums; }
li .wrong { color: #a3341f; }
form { padding-top: 1rem; }

input {
    width: 100%;
    padding: .45rem .65rem;
    font: inherit;
    color: inherit;
    background: var(--paper);
    border: 1px solid transparent;
    border-radius: .5rem;
}
input:focus-visible { outline: 2px solid var(--lead); outline-offset: 1px; background: #fff; }

button { padding: .45rem .9rem; font: inherit; font-weight: 600; color: #fff; background: var(--lead); border: 0; border-radius: .5rem; cursor: pointer; }
button:hover { background: #0f473b; }

@media (max-width: 26rem) {
    li, form { grid-template-columns: 1fr 5rem 4.5rem; gap: .5rem; }
}
`;

const PARSE_TEST = `import { describe, expect, it } from 'vitest';
import { parse } from '../src/parse.js';

describe('parse', () => {
    it('reads a single unit', () => {
        expect(parse('90s')).toBe(90_000);
    });
    it('adds several units', () => {
        expect(parse('1h 30m')).toBe(5_400_000);
    });
    it('reads decimal amounts', () => {
        expect(parse('1.5h')).toBe(5_400_000);
    });
    it('ignores case and spaces', () => {
        expect(parse(' 2 D ')).toBe(172_800_000);
    });
    it('throws on an empty string', () => {
        expect(() => parse('')).toThrow(RangeError);
    });
    it('throws on an unknown unit', () => {
        expect(() => parse('3 weeks')).toThrow(RangeError);
    });
});
`;

const FORMAT_TEST = `import { describe, expect, it } from 'vitest';
import { format } from '../src/format.js';
import { parse } from '../src/parse.js';

describe('format', () => {
    it('writes the largest units first', () => {
        expect(format(5_400_000)).toBe('1h 30m');
    });
    it('writes zero as 0s', () => {
        expect(format(0)).toBe('0s');
    });
    it('keeps milliseconds', () => {
        expect(format(1_250)).toBe('1s 250ms');
    });
    it('throws on a negative duration', () => {
        expect(() => format(-1)).toThrow(RangeError);
    });
    it('round-trips with parse', () => {
        expect(format(parse('2d 4h'))).toBe('2d 4h');
    });
});
`;

const PACKAGE = `{
  "name": "spanwise",
  "version": "0.4.1",
  "description": "A timesheet that reads durations as you say them.",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "test": "vitest run"
  },
  "devDependencies": {
    "vite": "^7.0.0",
    "vitest": "^3.2.0"
  },
  "license": "MIT"
}
`;

const README = `# spanwise

A timesheet that reads durations as you say them. No dependencies.

    pnpm dev     the page, on http://localhost:5173
    pnpm test    the tests

Units: ms, s, m, h, d. Amounts may be decimal: parse('1.5h').
`;

/** The repository as the branch stands before the agent touches it, in the order the tree lists it. */
export function initialFiles(): Files {
    return new Map([
        ['src/format.js', FORMAT],
        ['src/page.js', PAGE],
        ['src/parse.js', PARSE],
        ['src/units.js', UNITS_FILE],
        ['tests/format.test.js', FORMAT_TEST],
        ['tests/parse.test.js', PARSE_TEST],
        ['index.html', HTML],
        ['package.json', PACKAGE],
        ['README.md', README],
        ['style.css', STYLE],
    ]);
}

/** The highlighter's name for a file's language. */
export function languageOf(path: string): string {
    if (path.endsWith('.js')) return 'javascript';
    if (path.endsWith('.json')) return 'json';
    if (path.endsWith('.html')) return 'html';
    if (path.endsWith('.css')) return 'css';
    return 'text';
}
