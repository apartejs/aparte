/**
 * Text as a search compares it: no accents, lower case, trimmed — so "Écrire" finds "ecrire".
 * No DOM here: the role contract compiles without it.
 */
export function foldText(text: string): string {
    return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
}
