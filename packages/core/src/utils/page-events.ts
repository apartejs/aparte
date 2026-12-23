/**
 * Whether there is a page to hear and to tell.
 *
 * Not `typeof window`: React Native names its global object `window` and gives it neither
 * method, so a guard on the name let the call behind it throw.
 */
export function hasPageEvents(): boolean {
    return typeof window !== 'undefined'
        && typeof window.addEventListener === 'function'
        && typeof window.dispatchEvent === 'function';
}
