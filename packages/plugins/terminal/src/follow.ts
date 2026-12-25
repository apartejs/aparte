/** How near the end still is the end, in pixels: about a line. */
const NEAR = 24;

/** Keeps a box at the end of what is written in it, until the person scrolls up; back at the end, it follows again. */
export class Follow {
    private _follows = true;

    constructor(private readonly _box: HTMLElement) {
        _box.addEventListener('scroll', () => {
            // A box that is closed or out of sight has no height, and says nothing of where the person is.
            if (_box.clientHeight > 0) this._follows = _box.scrollHeight - _box.scrollTop - _box.clientHeight < NEAR;
        }, { passive: true });
        // Closed, there was nothing to scroll: as it opens, it shows the end.
        if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => this.keep()).observe(_box);
    }

    keep(): void {
        if (this._follows) this._box.scrollTop = this._box.scrollHeight;
    }
}
