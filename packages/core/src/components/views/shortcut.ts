/** A shortcut an app writes in words ("Ctrl+Shift+D", "Mod+K"): is it the one pressed, and how it reads. */
import { eventOrigin } from '../../utils/event-target.js';

const isMac = (): boolean => /Mac|iPhone|iPad/.test(navigator.platform);
/** What people write, and what the browser calls it. */
const NAMES: Readonly<Record<string, string>> = { space: ' ', up: 'arrowup', down: 'arrowdown', left: 'arrowleft', right: 'arrowright', esc: 'escape', del: 'delete', plus: '+' };

interface Combo { key: string; ctrl: boolean; meta: boolean; alt: boolean; shift: boolean }

function comboOf(keys: string): Combo {
    const parts = keys.toLowerCase().split('+').map((part) => part.trim());
    const key = parts.pop() ?? '';
    const has = (...names: string[]): boolean => names.some((name) => parts.includes(name));
    const mod = has('mod');
    return {
        key: NAMES[key] ?? key, alt: has('alt', 'option'), shift: has('shift'),
        ctrl: has('ctrl', 'control') || (mod && !isMac()), meta: has('cmd', 'meta') || (mod && isMac()),
    };
}

/**
 * The key above Tab is `` ` `` on one keyboard and `²` on another: it is the same key. A digit is its key,
 * whatever Shift writes with it. A letter goes by its place only where the keyboard writes none.
 */
function isKey(event: KeyboardEvent, key: string): boolean {
    if (event.key.toLowerCase() === key) return true;
    if (key === '`' || key === '²') return event.code === 'Backquote';
    if (/^\d$/.test(key)) return event.code === `Digit${key}`;
    return /^[a-z]$/.test(key) && !/^[ -~]$/.test(event.key) && event.code === `Key${key.toUpperCase()}`;
}

/** The person is writing: a key alone is theirs. */
function writes(event: KeyboardEvent): boolean {
    const at = eventOrigin(event);
    return at instanceof HTMLElement && (at.isContentEditable || at.matches('input, textarea, select, [contenteditable]:not([contenteditable="false"])'));
}

export function isShortcut(event: KeyboardEvent, keys: string): boolean {
    const combo = comboOf(keys);
    // AltGr says it is Ctrl and Alt, and writes a character.
    if (combo.key === '' || event.getModifierState('AltGraph')) return false;
    const alone = !combo.ctrl && !combo.meta && !combo.alt && !/^f\d+$/.test(combo.key);
    return event.ctrlKey === combo.ctrl && event.metaKey === combo.meta && event.altKey === combo.alt && event.shiftKey === combo.shift
        && isKey(event, combo.key) && !(alone && writes(event));
}

/** As the person reads it: `Mod` is ⌘ or Ctrl, by their computer. */
export function shortcutText(keys: string): string {
    return keys.replace(/\bmod\b/i, () => (isMac() ? '⌘' : 'Ctrl'));
}
