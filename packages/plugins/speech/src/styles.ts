/** The plugin's one stylesheet, put where the button is drawn: the page's head, or the shadow root it lives in. */
import styles from './speech.css?raw';

const STYLE_ATTR = 'data-aparte-dictation';

export function ensureStyles(node: Node): void {
    const root = node.getRootNode();
    const target = typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot ? root
        : root instanceof Document ? root.head : null;
    if (!target || target.querySelector(`style[${STYLE_ATTR}]`)) return;
    const sheet = document.createElement('style');
    sheet.setAttribute(STYLE_ATTR, '');
    sheet.textContent = styles;
    target.appendChild(sheet);
}
