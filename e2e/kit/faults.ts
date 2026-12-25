/**
 * Faults a kit can commit (`?fault=<name>` switches one on in the vanilla kit), each with one
 * scenario that goes red on it: the proof that the suite sees what it claims to see.
 *
 * Four faults are not in this table, because core makes up for them and no scenario can see
 * them: `loses-focus` (no focus given back after a close), `drops-focus` (no focus kept across a
 * render), `ignores-ime` (Enter answered during a composition) and `forces-value` (the field's
 * value written on every update).
 */
export const FAULTS: Record<string, { scenario: string }> = {
    'no-ready': { scenario: 'actions: one tab stop, arrows, Home, End' },
    'no-part': { scenario: 'actions: one tab stop, arrows, Home, End' },
    'deaf': { scenario: 'button: name, hint, shortcut, click, disabled' },
    'leaves-everything': { scenario: 'removing an open role' },
    'no-name': { scenario: 'button: the focus survives a change of meaning' },
    'acts-twice': { scenario: 'menu: keyboard, keep open, group, sub-menu, disabled entry' },
    'no-onclosed': { scenario: 'actions with a menu: loading, a pick told in the gesture, focus given back' },
    'escape-leaks': { scenario: 'Escape does not get out, seen from document' },
    'outside-layer': { scenario: 'chat inside a modal <dialog> of the browser' },
    'keeps-removed': { scenario: 'actions: toggle, disabled, removed item' },
    'no-tab-stop': { scenario: 'actions: one tab stop, arrows, Home, End' },
    'no-way-in': { scenario: 'actions: one tab stop, arrows, Home, End' },
    'no-rtl': { scenario: 'right to left, theme' },
    'veil-takes-focus': { scenario: 'question: a press on what is around it leaves the focus inside, and Escape still answers' },
    'half-a-line': { scenario: 'choice: the whole line of an answer takes it, once' },
    'closes-itself': { scenario: 'dialog: name, focus, Escape, close button, content kept' },
    'hardcoded-text': { scenario: 'texts: not one word of the kit' },
    'duplicate-ids': { scenario: 'two chats: each its own' },
    'no-invalid': { scenario: 'field: label, help, error, typing, Enter, Escape, leaving' },
    'no-filter': { scenario: 'list: open, search, choose, folded group' },
    'silent-groups': { scenario: 'list: open, search, choose, folded group' },
    'clock-exit': { scenario: 'typing 40 ms after a pick that opens a field' },
    'falls': { scenario: 'button: name, hint, shortcut, click, disabled' },
    'nameless-at-a-point': { scenario: 'menu: right click, at a point' },
    'swallows-enter': { scenario: 'field of several lines: Enter writes one, Ctrl with Enter answers' },
    'searches-the-choice': { scenario: 'list: searching when something is already chosen' },
    'silent-choice': { scenario: 'list: a reader hears its name, and what is chosen' },
    'silent-done': { scenario: 'tabs: one that is done says so' },
};
