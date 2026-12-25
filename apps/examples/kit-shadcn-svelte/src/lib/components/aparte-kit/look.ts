import type { Emphasis, Size, Tone } from '@aparte/core/kit';

/** What aparté calls a tone, an emphasis and a size, in the words of this app's Button. */
export const look = (tone: Tone, emphasis: Emphasis) =>
	tone === 'danger' && emphasis === 'solid'
		? 'destructive'
		: ({ solid: 'default', soft: 'outline', quiet: 'ghost' } as const)[emphasis];
export const sized = (size: Size, square: boolean) =>
	square
		? ({ sm: 'icon-sm', md: 'icon', lg: 'icon-lg' } as const)[size]
		: ({ sm: 'sm', md: 'default', lg: 'lg' } as const)[size];
/** shadcn's own destructive button is 3.8:1: under the 4.5 a text needs. */
export const reddened = (tone: Tone, emphasis: Emphasis) =>
	tone !== 'danger'
		? ''
		: emphasis === 'solid'
			? 'bg-destructive! text-white! dark:text-black!'
			: 'text-destructive';
/**
 * Bits hears Escape on the page, after whoever listens there: it stops here, and `leave` closes. One that
 * cancels a word being composed is the word's: Safari sends it afterwards, with 229 and no `isComposing`.
 */
export const onEscape = (leave: () => void) => (e: KeyboardEvent) => {
	if (e.key !== 'Escape') return;
	e.stopPropagation();
	if (e.isComposing || e.keyCode === 229) return;
	e.preventDefault();
	leave();
};
