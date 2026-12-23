/**
 * A fenced block ends at its own closing fence, wherever the block stands.
 *
 * The parser looked for a newline and three backticks at the very start of a line. A model
 * that puts a block in a list writes both fences two or three spaces in, so the closing one
 * was never seen and the whole end of the reply was drawn inside the block. Same cause, same
 * loss: a block in a quote (`> ` before each line), a block opened by four backticks because
 * it shows three, one opened by `~~~`, and an empty one.
 *
 * What stood before the fence on its line stands before every line of the block, so it goes
 * from the code — and, for a block in a list, from the text of the item that follows it:
 * left there, a paragraph four spaces in reads as code.
 *
 * Every case is read whole, one character at a time and cut in two at every place: a reply
 * arrives in pieces, and where a tokenizer cuts must not change what is drawn.
 */
import { describe, it, expect } from 'vitest';
import { AparteStreamParser } from '../aparte-stream-parser.js';

type Row = [type: string, content: string, language?: string];

function read(chunks: string[]): Row[] {
    const parser = new AparteStreamParser();
    const segments = chunks.flatMap((chunk) => parser.parse(chunk).segments);
    return [...segments, ...parser.finalize()].map((s) => {
        const { type, content, language } = s as { type: string; content: string; language?: string };
        return language === undefined ? [type, content] : [type, content, language];
    });
}

/** The segments of `reply`, whatever it was cut into on the way. */
function segmentsOf(reply: string): Row[] {
    const whole = read([reply]);
    expect(read([...reply]), 'one character at a time').toEqual(whole);
    for (let i = 1; i < reply.length; i++) {
        expect(read([reply.slice(0, i), reply.slice(i)]), `cut after ${JSON.stringify(reply.slice(0, i))}`).toEqual(whole);
    }
    return whole;
}

const lines = (...all: string[]): string => all.join('\n');

describe('a block in a list', () => {
    it('ends at its fence, three spaces in, and the reply goes on', () => {
        expect(segmentsOf('1. Install:\n\n   ```bash\n   npm i\n   ```\n\n2. Start the server.\n\nThat is all.')).toEqual([
            ['text', '1. Install:\n\n'],
            ['code', 'npm i', 'bash'],
            ['text', '\n2. Start the server.\n\nThat is all.'],
        ]);
    });

    it('keeps the indentation the code has of its own, and its blank lines', () => {
        expect(segmentsOf(lines('- In Python:', '', '  ```py', '  def f():', '      return 1', '', '  f()', '  ```', '- Next'))).toEqual([
            ['text', '- In Python:\n\n'],
            ['code', 'def f():\n    return 1\n\nf()', 'py'],
            ['text', '- Next'],
        ]);
    });

    it('is read the same when it opens on the marker\'s own line', () => {
        expect(segmentsOf(lines('1. ```js', '   a()', '   ```', '2. Next'))).toEqual([
            ['text', '1. '],
            ['code', 'a()', 'js'],
            ['text', '2. Next'],
        ]);
        // Four spaces under a two-column marker, as many write a list.
        expect(segmentsOf(lines('- ```js', '    a()', '    ```', '- Next'))).toEqual([
            ['text', '- '],
            ['code', '  a()', 'js'],
            ['text', '- Next'],
        ]);
    });

    it('and when it opens after words, on a line of the item', () => {
        expect(segmentsOf(lines('- Run: ```sh', '  npm i', '  ```', '- Next'))).toEqual([
            ['text', '- Run: '],
            ['code', 'npm i', 'sh'],
            ['text', '- Next'],
        ]);
    });

    it('counts a tab as the columns it takes', () => {
        expect(segmentsOf('1. Build:\n\n\t```make\n\tall:\n\t\tgo build\n\t```\n\nDone.')).toEqual([
            ['text', '1. Build:\n\n'],
            ['code', 'all:\n\tgo build', 'make'],
            ['text', '\nDone.'],
        ]);
    });

    it('takes lines that start further left than its fence, the closing one too', () => {
        expect(segmentsOf(lines('1. Install:', '   ```bash', 'npm i', '  npm start', '```', '2. Next'))).toEqual([
            ['text', '1. Install:\n'],
            ['code', 'npm i\nnpm start', 'bash'],
            ['text', '2. Next'],
        ]);
    });

    it('leaves the rest of the item as text, not as code: four spaces in would read as a code block', () => {
        expect(segmentsOf(lines('1.  **Install**', '    ```bash', '    npm i', '    ```', '    Wait for the end.', '', '    Then go on.', '', '2.  **Start**', '    Open the page.'))).toEqual([
            ['text', '1.  **Install**\n'],
            ['code', 'npm i', 'bash'],
            ['text', 'Wait for the end.\n\nThen go on.\n\n2.  **Start**\n    Open the page.'],
        ]);
    });

    it('and the items around it, each at its own depth', () => {
        expect(segmentsOf(lines('1. A', '    - B:', '      ```js', '      a()', '      ```', '      After it.', '    - C', '      - D', '', 'End.'))).toEqual([
            ['text', '1. A\n    - B:\n'],
            ['code', 'a()', 'js'],
            ['text', 'After it.\n- C\n  - D\n\nEnd.'],
        ]);
    });

    it('starts the next numbered item on a paragraph of its own: only a first item can follow text directly', () => {
        expect(segmentsOf(lines('1. Install:', '   ```bash', '   npm i', '   ```', '   It takes a minute.', '2. Start:', '   ```bash', '   npm start', '   ```', '3. Open the page.'))).toEqual([
            ['text', '1. Install:\n'],
            ['code', 'npm i', 'bash'],
            ['text', 'It takes a minute.\n\n2. Start:\n'],
            ['code', 'npm start', 'bash'],
            ['text', '3. Open the page.'],
        ]);
    });

    it('a second block in the item ends at its own fence, after text or on a line of it', () => {
        expect(segmentsOf(lines('- A', '    ```js', '    a()', '    ```', '    Then:', '    ```js', '    b()', '    ```', '    Or: ```js', '    c()', '    ```', 'End.'))).toEqual([
            ['text', '- A\n'],
            ['code', 'a()', 'js'],
            ['text', 'Then:\n'],
            ['code', 'b()', 'js'],
            ['text', 'Or: '],
            ['code', 'c()', 'js'],
            ['text', 'End.'],
        ]);
    });

    it('ends with the reply when nothing follows its fence, or when it never closes', () => {
        expect(segmentsOf('- A\n  ```js\n  a()\n  ```')).toEqual([['text', '- A\n'], ['code', 'a()', 'js']]);
        expect(segmentsOf('- A\n  ```js\n  a()\n  b()')).toEqual([['text', '- A\n'], ['code', 'a()\nb()', 'js']]);
    });

    it('is read the same with Windows line endings', () => {
        expect(segmentsOf('1. A\r\n\r\n   ```js\r\n   a()\r\n   ```\r\n\r\nEnd.')).toEqual([
            ['text', '1. A\r\n\r\n'],
            ['code', 'a()\r', 'js'],
            ['text', '\r\nEnd.'],
        ]);
    });
});

describe('a block in a quote', () => {
    it('ends at its fence, and its lines lose their quote mark', () => {
        expect(segmentsOf(lines('> Note:', '> ```js', '> if (a) {', '>   b();', '> }', '> ```', '> and so on.', '', 'End.'))).toEqual([
            ['text', '> Note:\n'],
            ['code', 'if (a) {\n  b();\n}', 'js'],
            ['text', '> and so on.\n\nEnd.'],
        ]);
    });

    it('leaves no empty quote behind when it is all the quote holds', () => {
        expect(segmentsOf(lines('> ```sh', '> npm i', '> ```', '', 'End.'))).toEqual([
            ['code', 'npm i', 'sh'],
            ['text', '\nEnd.'],
        ]);
    });

    it('reads a mark with no space after it, a blank line with no mark, and a quote in a list', () => {
        expect(segmentsOf(lines('>```sh', '>npm i', '', '>npm start', '>```', 'End.'))).toEqual([
            ['code', 'npm i\n\nnpm start', 'sh'],
            ['text', 'End.'],
        ]);
        expect(segmentsOf(lines('- A', '', '  > ```sh', '  > npm i', '  > ```', '- B'))).toEqual([
            ['text', '- A\n\n'],
            ['code', 'npm i', 'sh'],
            ['text', '- B'],
        ]);
        expect(segmentsOf(lines('> - ```sh', '>   npm i', '>   ```', '> - B'))).toEqual([
            ['text', '> - '],
            ['code', 'npm i', 'sh'],
            ['text', '> - B'],
        ]);
    });

    it('takes its quote mark up to three spaces in, and leaves one further along to the code', () => {
        expect(segmentsOf(lines('> > ```txt', '>  > a', '   >    > b', '> >      > c', '      > d', '> > ```', 'End.'))).toEqual([
            ['code', 'a\nb\n     > c\n      > d', 'txt'],
            ['text', 'End.'],
        ]);
    });

    it('but a quote mark in a block that is not in a quote is code', () => {
        expect(segmentsOf(lines('```txt', '> ```', '> quoted', '```', 'End.'))).toEqual([
            ['code', '> ```\n> quoted', 'txt'],
            ['text', 'End.'],
        ]);
    });
});

describe('a longer fence, or one of tildes', () => {
    it('four backticks hold three: the block shows them, and the reply goes on after four', () => {
        expect(segmentsOf(lines('Write it so:', '', '````markdown', '```js', 'a()', '```', '````', '', 'End.'))).toEqual([
            ['text', 'Write it so:\n\n'],
            ['code', '```js\na()\n```', 'markdown'],
            ['text', '\nEnd.'],
        ]);
    });

    it('names its language by what follows the whole run', () => {
        expect(segmentsOf(lines('````js', 'a()', '````', 'End.'))).toEqual([['code', 'a()', 'js'], ['text', 'End.']]);
        expect(segmentsOf(lines('````', 'plain', '````', 'End.'))).toEqual([['code', 'plain', ''], ['text', 'End.']]);
    });

    it('a closing fence may be longer than the opening one, and leaves nothing of itself', () => {
        expect(segmentsOf(lines('```js', 'a()', '`````', 'End.'))).toEqual([['code', 'a()', 'js'], ['text', 'End.']]);
    });

    it('tildes open and close a block, whatever backticks it holds', () => {
        expect(segmentsOf(lines('~~~js', 'const s = "```";', '```', '~~~', 'End.'))).toEqual([
            ['code', 'const s = "```";\n```', 'js'],
            ['text', 'End.'],
        ]);
        expect(segmentsOf(lines('~~~ js', 'a()', '~~~', 'End.'))).toEqual([['code', 'a()', 'js'], ['text', 'End.']]);
        expect(segmentsOf(lines('1. A', '   ~~~sh', '   npm i', '   ~~~', '2. ~~~sh', '   npm start', '   ~~~', 'End.'))).toEqual([
            ['text', '1. A\n'],
            ['code', 'npm i', 'sh'],
            ['text', '2. '],
            ['code', 'npm start', 'sh'],
            ['text', 'End.'],
        ]);
    });

    it('and tildes anywhere else are text: only a language after them says they are a fence', () => {
        for (const text of ['It takes ~~~ an hour.\nDone.', '~~Struck~~ out.\nDone.', '~ 5 minutes', 'a ~~~js\nb']) {
            expect(segmentsOf(text)).toEqual([['text', text]]);
        }
        // What a compiler underlines, in a message pasted as it is.
        for (const text of [
            lines('a.ts:1:5 - error TS2551', '', '1 foo.bar()', '      ~~~', '', 'So rename it.'),
            lines('a.c:1:9: warning', '  foo(bar);', '  ~~~~^~~~', 'So cast it.'),
            lines('foo.bar()', '~~~~~~~ expected a string', 'So cast it.'),
            lines('1 foo.bar()', '      ~~~'),
        ]) {
            expect(segmentsOf(text)).toEqual([['text', text]]);
        }
    });
});

describe('what is not a closing fence', () => {
    it('an empty block ends at the fence under it', () => {
        expect(segmentsOf(lines('```js', '```', 'End.'))).toEqual([['code', '', 'js'], ['text', 'End.']]);
        expect(segmentsOf(lines('- A', '  ```js', '  ```', '- B'))).toEqual([['text', '- A\n'], ['code', '', 'js'], ['text', '- B']]);
    });

    it('three backticks four spaces past the block are code: a docstring, a nested example', () => {
        expect(segmentsOf(lines('```py', 'def f():', '    """', '    ```', '    f()', '    ```', '    """', '```', 'End.'))).toEqual([
            ['code', 'def f():\n    """\n    ```\n    f()\n    ```\n    """', 'py'],
            ['text', 'End.'],
        ]);
    });

    it('a fence that names a language opens a block, so it is a line of this one', () => {
        expect(segmentsOf(lines('```txt', 'Answer with:', '```js', 'a()', '```', 'End.'))).toEqual([
            ['code', 'Answer with:\n```js\na()', 'txt'],
            ['text', 'End.'],
        ]);
    });

    it('words after the closing fence, on its line, are text', () => {
        expect(segmentsOf(lines('```js', 'a()', '```.', 'End.'))).toEqual([['code', 'a()', 'js'], ['text', '.\nEnd.']]);
        expect(segmentsOf(lines('```js', 'a()', '``` That is it.', 'End.'))).toEqual([['code', 'a()', 'js'], ['text', ' That is it.\nEnd.']]);
    });
});

describe('what is not an opening fence', () => {
    it('three backticks closed on their line are inline code', () => {
        for (const text of ['Type ```npm i``` and press Enter.\nEnd.', 'Type ```npm i``` or ```npm ci```.\n\nEnd.', '- Type ```npm i```\n- End.', 'Type ```npm i```\n```npm ci``` works too.\nEnd.']) {
            expect(segmentsOf(text)).toEqual([['text', text]]);
        }
        expect(segmentsOf('Type ```npm i```')).toEqual([['text', 'Type ```npm i```']]);
        expect(segmentsOf(lines('The ```chars``` option:', '```js', 'a()', '```', 'End.'))).toEqual([
            ['text', 'The ```chars``` option:\n'],
            ['code', 'a()', 'js'],
            ['text', 'End.'],
        ]);
    });

    it('three backticks a sentence goes on after are text; a language alone after words opens a block', () => {
        for (const text of ['Open it with ``` and a language, as in the guide.\nEnd.', '<!-- ``` -->\nEnd.']) {
            expect(segmentsOf(text)).toEqual([['text', text]]);
        }
        expect(segmentsOf(lines('Like this: ```js', 'a()', '```', 'End.'))).toEqual([
            ['text', 'Like this: '],
            ['code', 'a()', 'js'],
            ['text', 'End.'],
        ]);
        // At the start of a line, the words after the language are the fence's own.
        expect(segmentsOf(lines('```js title="a.js"', 'a()', '```', 'End.'))).toEqual([
            ['code', 'a()', 'js title="a.js"'],
            ['text', 'End.'],
        ]);
    });
});

describe('a reply wrapped in a markdown block', () => {
    it('is still read as the reply, indented or quoted, and neither fence is left in it', () => {
        expect(segmentsOf(lines('```markdown', '# Title', '', '```js', 'a()', '```', 'More.', '```', 'End.'))).toEqual([
            ['text', '# Title\n\n'],
            ['code', 'a()', 'js'],
            ['text', 'More.\n'],
            ['text', 'End.'],
        ]);
        expect(segmentsOf(lines('- A', '    ```md', '    **bold**', '    ```', '- B'))).toEqual([
            ['text', '- A\n'],
            ['text', '**bold**\n'],
            ['text', '- B'],
        ]);
    });
});

/**
 * Three backticks with no language are a block of code: a file tree, a log, a drawing in
 * characters. They were dropped, both of them, and what they held was read as prose, its lines
 * run together: the closing fence of a reply wrapped in a markdown block looks the same.
 */
describe('a block with no language', () => {
    it('is code, as it was written', () => {
        expect(segmentsOf(lines('The tree:', '', '```', 'src/', '  a.ts', '', '  b.ts', '```', '', 'End.'))).toEqual([
            ['text', 'The tree:\n\n'],
            ['code', 'src/\n  a.ts\n\n  b.ts', ''],
            ['text', '\nEnd.'],
        ]);
    });

    it('in a list, in a quote, and when a compiler underlines in it', () => {
        expect(segmentsOf(lines('1. ```', '   src/', '     a.ts', '   ```', '2. Next'))).toEqual([
            ['text', '1. '],
            ['code', 'src/\n  a.ts', ''],
            ['text', '2. Next'],
        ]);
        expect(segmentsOf(lines('> ```', '> plain', '> ```', 'End.'))).toEqual([['code', 'plain', ''], ['text', 'End.']]);
        expect(segmentsOf(lines('```', '1 foo.bar()', '      ~~~ts', '```', 'End.'))).toEqual([
            ['code', '1 foo.bar()\n      ~~~ts', ''],
            ['text', 'End.'],
        ]);
    });

    it('leaves nothing when it holds nothing at the end of the reply', () => {
        for (const end of ['```', '```\n', '```\n\n  ']) {
            expect(segmentsOf(`\`\`\`js\na()\n\`\`\`\nEnd.\n${end}`)).toEqual([['code', 'a()', 'js'], ['text', 'End.']]);
        }
    });

    it('is not opened by a fence that may be the end of one already closed: the reply is never swallowed', () => {
        // The reply wrapped in a markdown block: its last fence, and the ones of a tree in it.
        expect(segmentsOf(lines('```md', '# T', '```', 'src/', '```', '```', '', 'End.'))).toEqual([
            ['text', '# T\n'],
            ['text', 'src/\n'],
            ['text', '\nEnd.'],
        ]);
        // An example in a block, both of three backticks: the first bare fence ends the block.
        expect(segmentsOf(lines('```txt', 'Answer with:', '```js', 'a()', '```', 'and no more.', '```', '', 'End.'))).toEqual([
            ['code', 'Answer with:\n```js\na()', 'txt'],
            ['text', 'and no more.\n'],
            ['text', '\nEnd.'],
        ]);
        // After words, three backticks may only be mentioned.
        expect(segmentsOf(lines('Put it between ```', 'and close it with ```', '', 'End.')).map((row) => row[0])).not.toContain('code');
    });

    it('and a reply that is next is read afresh', () => {
        const parser = new AparteStreamParser();
        parser.parse('```md\n# T\n```\n');
        parser.finalize();
        const [code] = parser.parse('```\nsrc/\n```\n').segments;
        expect(code).toMatchObject({ type: 'code', content: 'src/' });
    });
});

describe('a reply made of anything', () => {
    /** Lines of what fences are made of, put together at random: the cases nobody thought of. */
    it('is read the same however it is cut', () => {
        let seed = 7;
        const random = (n: number): number => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n;
        const pick = (all: string[]): string => all[random(all.length)]!;
        const line = (): string =>
            pick(['', '', '  ', '   ', '    ', '      ', '\t', '> ', '>', '> > ', '- ', '1. ', '2. ', '  - ', '  > ', '> - '])
            + pick(['```', '```', '```js', '```js', '````', '```markdown', '~~~', '~~~js', '``` end.', 'word', 'two words', 'a ```c``` d', 'x: ```js', '`c`', '2', '', '', '<think>', '</think>'])
            + pick(['\n', '\n', '\n', '\n\n', '\r\n', '  ']);
        for (let n = 0; n < 2000; n++) {
            const reply = Array.from({ length: 2 + random(10) }, line).join('');
            const pieces: string[] = [];
            for (let i = 0; i < reply.length;) { const size = 1 + random(7); pieces.push(reply.slice(i, i + size)); i += size; }
            expect(read(pieces), JSON.stringify(pieces)).toEqual(read([reply]));
        }
    });
});

describe('a line that never ends', () => {
    /**
     * A model can write twenty thousand backticks, or spaces, on one line. Each piece of it is read
     * as it comes, so a pattern that goes back over the line at every one freezes the page: a line
     * of backticks alone took minutes. The time is a wide margin over what it takes (under 100 ms).
     */
    it('is read in a time that follows its length', () => {
        const N = 20_000;
        const fill = (piece: string): string => piece.repeat(Math.ceil(N / piece.length));
        for (const [name, reply] of Object.entries({
            'backticks': fill('`'),
            'backticks in a block': '````js\n' + fill('`'),
            'tildes': fill('~'),
            'spaces': fill(' '),
            'spaces in a block': '```js\n' + fill(' '),
            'quote marks': fill('>'),
            'a block three thousand quotes deep': '>'.repeat(3000) + '```js\n' + fill('>\n'),
            'list markers': fill('- '),
            'numbers': fill('1. '),
            'inline code': fill('```a``` '),
        })) {
            for (const piece of [4, reply.length]) {
                const parser = new AparteStreamParser();
                const from = performance.now();
                for (let i = 0; i < reply.length; i += piece) parser.parse(reply.slice(i, i + piece));
                parser.finalize();
                expect(performance.now() - from, `${name}, ${piece} characters at a time`).toBeLessThan(2000);
            }
        }
    });
});
