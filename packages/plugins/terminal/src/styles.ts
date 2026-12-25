/**
 * The plugin's one stylesheet, put on the page once, by the first command drawn.
 */
import styles from './terminal.css?raw';

const STYLE_ID = 'aparte-terminal-styles';

/** The sheet, as the plugin puts it on the page. */
export const TERMINAL_STYLES = styles;

/** Put the sheet on the page, unless it is there already. */
export function ensureStyles(doc: Document = document): void {
    if (doc.getElementById(STYLE_ID)) return;
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = styles;
    doc.head.appendChild(style);
}
