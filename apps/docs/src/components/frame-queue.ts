/**
 * Loads the live frames of a grid a few at a time, the ones on screen first.
 *
 * Each frame is a whole page, and frames of one site share one thread. With `loading="lazy"` a browser starts every frame
 * within a couple of screens at once, so the eight a reader sees waited for the fifty they do not. A frame that waits its
 * turn is written with `data-src`; its address is given here.
 */
const AT_ONCE = 3;
/** A frame that never says it has loaded gives its turn back. */
const PATIENCE = 4000;

const near = new Set<HTMLIFrameElement>(), seen = new Set<HTMLIFrameElement>();
let loading = 0;

function next(): void {
    while (loading < AT_ONCE) {
        const frame = [...near].find((one) => seen.has(one)) ?? near.values().next().value;
        if (!frame) return;
        near.delete(frame);
        nearby.unobserve(frame.parentElement!);
        onScreen.unobserve(frame.parentElement!);
        loading += 1;
        const done = (): void => {
            clearTimeout(late);
            frame.removeEventListener('load', done);
            loading -= 1;
            next();
        };
        const late = setTimeout(done, PATIENCE);
        frame.addEventListener('load', done);
        frame.src = frame.dataset.src!;
    }
}

// The tile is watched, not the frame: a frame is moved and scaled inside it.
const keep = (set: Set<HTMLIFrameElement>, margin: string): IntersectionObserver =>
    new IntersectionObserver((entries) => {
        for (const { isIntersecting, target } of entries) {
            const frame = target.querySelector('iframe');
            if (frame) set[isIntersecting ? 'add' : 'delete'](frame);
        }
        next();
    }, { rootMargin: margin });
const onScreen = keep(seen, '0px');
const nearby = keep(near, '75% 0px');

for (const frame of document.querySelectorAll<HTMLIFrameElement>('iframe[data-src]')) {
    onScreen.observe(frame.parentElement!);
    nearby.observe(frame.parentElement!);
}

export {};
