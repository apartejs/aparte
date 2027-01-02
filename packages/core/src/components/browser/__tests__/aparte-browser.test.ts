import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineBrowser, type AparteBrowser, type AparteBrowserPage } from '../aparte-browser.js';

defineBrowser();

let browser: AparteBrowser;
const tick = (): Promise<void> => new Promise((done) => setTimeout(done, 0));
const frame = (): HTMLIFrameElement | null => browser.querySelector('iframe');
const button = (name: string): HTMLButtonElement => browser.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
const address = (): HTMLInputElement => browser.querySelector('input')!;
const type = async (url: string): Promise<void> => {
    address().value = url;
    address().dispatchEvent(new Event('input', { bubbles: true }));
    address().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await tick();
};

beforeEach(() => {
    document.body.innerHTML = '<aparte-browser></aparte-browser>';
    browser = document.querySelector('aparte-browser')!;
});
afterEach(() => document.body.replaceChildren());

describe('<aparte-browser>', () => {
    it('starts with no page, and an address to type', () => {
        expect(frame()).toBeNull();
        expect(browser.url).toBe('');
        expect(browser.hasAttribute('data-empty')).toBe(true);
        expect(address()).not.toBeNull();
        expect(button('Reload').disabled).toBe(true);
        expect(button('Back').disabled).toBe(true);
    });

    it('asks the app what an address shows, and draws the page in a frame of its own', async () => {
        const resolve = vi.fn((): AparteBrowserPage => ({ srcdoc: '<h1>Hours</h1>', title: 'Hours' }));
        browser.resolve = resolve;
        const went = vi.fn();
        browser.addEventListener('aparte-browser-navigate', (e) => went((e as CustomEvent).detail));
        await type('localhost:5173');
        expect(resolve).toHaveBeenCalledWith('http://localhost:5173/');
        expect(frame()!.srcdoc).toBe('<h1>Hours</h1>');
        // Its scripts run, and cannot reach this page.
        expect(frame()!.getAttribute('sandbox')).toContain('allow-scripts');
        expect(frame()!.getAttribute('sandbox')).not.toContain('allow-same-origin');
        expect(frame()!.title).toBe('Hours');
        expect(address().value).toBe('http://localhost:5173/');
        expect(went).toHaveBeenCalledWith({ url: 'http://localhost:5173/', title: 'Hours' });
    });

    it('goes to a site by itself, and never lets this page’s own address out of the box', async () => {
        await type('example.com');
        expect(frame()!.src).toBe('https://example.com/');
        expect(frame()!.getAttribute('sandbox')).toContain('allow-same-origin');
        await type(location.origin);
        expect(frame()!.getAttribute('sandbox')).not.toContain('allow-same-origin');
    });

    it('goes nowhere for what is not an address of a page', async () => {
        await type('javascript:alert(1)');
        expect(frame()).toBeNull();
        browser.resolve = () => ({ src: 'javascript:alert(1)' });
        await type('localhost:1');
        expect(frame()).toBeNull();
    });

    it('says why an address does not answer, and shows no page', async () => {
        browser.resolve = (url) => (url.includes('5173') ? { srcdoc: 'yes' } : { refused: 'Nothing answers there.' });
        await type('localhost:5173');
        await type('localhost:9');
        expect(frame()).toBeNull();
        expect(browser.querySelector('.aparte-browser__none')!.textContent).toContain('Nothing answers there.');
        browser.resolve = () => { throw new Error('offline'); };
        await type('localhost:8');
        expect(browser.querySelector('.aparte-browser__none')!.textContent).toContain('offline');
    });

    it('goes back and forth through what was opened, and a new address forgets what was ahead', async () => {
        browser.resolve = (url) => ({ srcdoc: url });
        await type('localhost:1');
        await type('localhost:2');
        button('Back').click();
        await tick();
        expect(browser.url).toBe('http://localhost:1/');
        expect(button('Back').disabled).toBe(true);
        button('Forward').click();
        await tick();
        expect(browser.url).toBe('http://localhost:2/');
        button('Back').click();
        await type('localhost:3');
        expect(button('Forward').disabled).toBe(true);
    });

    it('reads the page again on reload, in the same frame', async () => {
        let n = 0;
        browser.resolve = () => ({ srcdoc: String(++n) });
        await type('localhost:1');
        const was = frame();
        button('Reload').click();
        await tick();
        expect(frame()).toBe(was);
        expect(frame()!.srcdoc).toBe('2');
        expect(button('Back').disabled).toBe(true);
    });

    it('keeps the last address when an answer comes late', async () => {
        const late: ((page: AparteBrowserPage) => void)[] = [];
        browser.resolve = () => new Promise((done) => { late.push(done); });
        browser.url = 'http://localhost:1/';
        await tick();
        browser.url = 'http://localhost:2/';
        await tick();
        late[1]!({ srcdoc: 'two' });
        await tick();
        late[0]!({ srcdoc: 'one' });
        await tick();
        expect(frame()!.srcdoc).toBe('two');
    });

    it('offers what the app has to start with, while no page is open', async () => {
        const act = vi.fn();
        browser.starts = [{ label: 'pnpm dev', description: 'Start it and open the page', act }];
        const offer = [...browser.querySelectorAll<HTMLButtonElement>('.aparte-browser__none button')].find((el) => el.textContent!.includes('pnpm dev'))!;
        offer.click();
        expect(act).toHaveBeenCalledOnce();
    });

    it('opens the page outside, without telling it where it comes from', async () => {
        const open = vi.spyOn(window, 'open').mockReturnValue(null);
        expect(button('Open in a new tab').disabled).toBe(true);
        await type('example.com');
        button('Open in a new tab').click();
        expect(open).toHaveBeenCalledWith('https://example.com/', '_blank', 'noopener,noreferrer');
        open.mockRestore();
    });

    it('asks the app for an address given before it, and once', async () => {
        document.body.innerHTML = '<aparte-browser url="http://localhost:5173/"></aparte-browser>';
        const mine = document.querySelector('aparte-browser')!;
        const resolve = vi.fn((): AparteBrowserPage => ({ refused: 'Not yet.' }));
        mine.resolve = resolve;
        await tick();
        expect(resolve).toHaveBeenCalledOnce();
        expect(mine.querySelector('iframe')).toBeNull();
        // Shown already when it comes: what it says takes its place. Written again, it reads nothing.
        document.body.innerHTML = '<aparte-browser url="http://localhost:5173/"></aparte-browser>';
        const other = document.querySelector('aparte-browser')!;
        await tick();
        expect(other.querySelector('iframe')!.src).toBe('http://localhost:5173/');
        const page = vi.fn((): AparteBrowserPage => ({ srcdoc: 'mine' }));
        other.resolve = page;
        await tick();
        expect(other.querySelector('iframe')!.srcdoc).toBe('mine');
        other.resolve = () => page();
        await tick();
        expect(page).toHaveBeenCalledOnce();
    });

    it('waits to be in the page, and draws its address over it', async () => {
        const mine = document.createElement('aparte-browser') as AparteBrowser;
        mine.url = 'localhost:5173?tab=1#top';
        document.body.append(mine);
        await tick();
        expect(mine.firstElementChild!.className).toBe('aparte-browser__bar');
        expect(mine.querySelector('iframe')!.src).toBe('http://localhost:5173/?tab=1#top');
    });

    it('gives the page the focus of the button that opened it', async () => {
        browser.resolve = () => ({ srcdoc: 'yes' });
        browser.starts = [{ label: 'Run it', act: () => { browser.url = 'localhost:1'; } }];
        const offer = [...browser.querySelectorAll<HTMLButtonElement>('.aparte-browser__none button')].at(-1)!;
        offer.focus();
        offer.click();
        await tick();
        expect(document.activeElement).toBe(frame());
    });

    it('takes its address from the page', async () => {
        document.body.innerHTML = '<aparte-browser url="https://example.com/a"></aparte-browser>';
        await tick();
        expect(document.querySelector('iframe')!.src).toBe('https://example.com/a');
    });
});
