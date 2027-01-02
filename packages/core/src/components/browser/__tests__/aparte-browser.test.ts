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

    describe('a page that goes elsewhere by itself', () => {
        const loads = (): void => { frame()!.dispatchEvent(new Event('load')); };
        const opened = async (): Promise<void> => {
            browser.resolve = (url) => ({ src: url, title: 'Preview' });
            await type('localhost:5173');
            loads();
        };

        it('its address is no longer said: where it went is not known', async () => {
            await opened();
            expect(address().value).toBe('http://localhost:5173/');
            loads();
            expect(address().value).toBe('');
            expect(frame()!.hasAttribute('title')).toBe(false);
            // The element still goes back to where it was sent.
            expect(browser.url).toBe('http://localhost:5173/');
            button('Reload').click();
            await tick();
            expect(address().value).toBe('http://localhost:5173/');
            loads();
            expect(address().value).toBe('http://localhost:5173/');
            expect(frame()!.title).toBe('Preview');
        });

        it('what is being typed stays', async () => {
            await opened();
            address().value = 'localhost:9';
            address().dispatchEvent(new Event('input', { bubbles: true }));
            loads();
            expect(address().value).toBe('localhost:9');
        });

        it('one that starts again because it was moved in the page has gone nowhere', async () => {
            await opened();
            document.body.append(browser);
            loads();
            expect(address().value).toBe('http://localhost:5173/');
        });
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

    it('shows where the agent is on the page, and says when it got there', async () => {
        const pointer = (): HTMLElement | null => browser.querySelector('.aparte-browser__pointer');
        browser.resolve = () => ({ srcdoc: '<button>Add</button>' });
        browser.url = 'localhost:5173';
        await tick();
        expect(pointer()).toBeNull();
        await browser.point({ x: 40, y: 12.5, label: 'Add' });
        expect(pointer()!.style.translate).toBe('40px 12.5px');
        expect(pointer()!.textContent).toBe('Add');
        // It is the line of the chat that says it: this is a picture.
        expect(pointer()!.getAttribute('aria-hidden')).toBe('true');

        // It glides to the next one: whoever acts on the page waits for it, and for the press.
        let there!: () => void;
        const glide = new Promise<void>((done) => { there = done; });
        pointer()!.getAnimations = () => [{ finished: glide } as unknown as Animation];
        const arrived = vi.fn();
        const moved = browser.point({ x: 90, y: 30, press: true }).then(arrived);
        await tick();
        expect(arrived).not.toHaveBeenCalled();
        expect(pointer()!.hasAttribute('data-press')).toBe(false);
        there();
        await moved;
        expect(pointer()!.hasAttribute('data-press')).toBe(true);
        expect(pointer()!.textContent).toBe('');

        await browser.point(null);
        expect(pointer()).toBeNull();
    });

    it('keeps the agent’s last place when it is sent elsewhere on its way', async () => {
        browser.resolve = () => ({ srcdoc: '<button>Add</button>' });
        browser.url = 'localhost:5173';
        await tick();
        await browser.point({ x: 1, y: 1 });
        const pointer = browser.querySelector<HTMLElement>('.aparte-browser__pointer')!;
        pointer.getAnimations = () => [{ finished: Promise.reject(new DOMException('', 'AbortError')) } as unknown as Animation];
        const first = browser.point({ x: 50, y: 50, press: true });
        const second = browser.point({ x: 60, y: 60 });
        await Promise.all([first, second]);
        expect(pointer.style.translate).toBe('60px 60px');
        expect(pointer.hasAttribute('data-press')).toBe(false);
    });

    it('gives the window of its page, to speak to it', async () => {
        expect(browser.contentWindow).toBeNull();
        browser.resolve = () => ({ srcdoc: '<p>Hi</p>' });
        browser.url = 'localhost:5173';
        await tick();
        expect(browser.contentWindow).toBe(frame()!.contentWindow);
    });

    it('takes its address from the page', async () => {
        document.body.innerHTML = '<aparte-browser url="https://example.com/a"></aparte-browser>';
        await tick();
        expect(document.querySelector('iframe')!.src).toBe('https://example.com/a');
    });
});
