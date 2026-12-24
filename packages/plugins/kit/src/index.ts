/**
 * @aparte/kit — aparté's own look. The stylesheet is what the package holds:
 *
 *     import '@aparte/kit/styles.css';
 *
 * This module imports no sheet, on purpose. A bundler in development writes a sheet where the
 * module that imports it is run, which is after the page has loaded core's: the kit's rules would
 * then come last, and win where the chat dresses a button of its own (the header's button came back
 * beside an open sidebar). One file, loaded by name, has one order.
 *
 * @packageDocumentation
 */
export {};
