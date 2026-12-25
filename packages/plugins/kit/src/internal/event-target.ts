/**
 * Where an event really started, and what really has the focus: seen from outside a shadow root, both
 * are its host. A chat may live in an app's. Core has the same two, private to it.
 */
export function eventOrigin(e: Event): EventTarget | null {
    return e.composedPath?.()[0] ?? e.target;
}
export function activeElementIn(node: Node): Element | null {
    return (node.getRootNode() as Partial<DocumentOrShadowRoot>).activeElement ?? document.activeElement;
}
