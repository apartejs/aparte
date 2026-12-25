/** The one button of an element of the message box: its place, and what the chat's kit draws there. */
import { buttonBox } from '../../roles/box.js';
import { mountButton, type RoleAsk, type RoleHandle } from '../../roles/index.js';

export class ButtonPlace {
    /** `null` until it is asked for, and where the app wrote a button of its own. */
    box: HTMLElement | null = null;
    private _button: RoleHandle<'button'> | null = null;

    /** `own`: the class an app gives a button it wrote in the element, which is then the app's, end to end. */
    constructor(private readonly _host: HTMLElement, private readonly _className: string, private readonly _own?: string) {}

    ask(ask: RoleAsk<HTMLElement>['button']): void {
        if (this.box?.parentElement === this._host) { this._button!.update(ask); return; }
        if (this._own && this._host.querySelector(`.${this._own}:not([data-aparte-role])`)) return;
        this._button?.destroy(); // something emptied the element
        this.box = buttonBox(this._className);
        this._host.replaceChildren(this.box); // then the ask: a kit draws where the box is
        this._button = mountButton(this.box, ask, { owner: this._host });
    }
}
