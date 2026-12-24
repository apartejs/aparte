/** The last `length` characters of a text, never opening on half of one: a lone surrogate is refused by some JSON readers. */
export const endOf = (text: string, length: number): string => (text.length > length ? text.slice(-length).replace(/^[\uDC00-\uDFFF]/, '') : text);
