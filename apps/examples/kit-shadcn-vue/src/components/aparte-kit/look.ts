import type { Emphasis, Size, Tone } from '@aparte/core/kit'

/** What aparté calls a tone, an emphasis and a size, in the words of this app's Button. */
export const look = (tone: Tone, emphasis: Emphasis) =>
  tone === 'danger' && emphasis === 'solid'
    ? 'destructive'
    : ({ solid: 'default', soft: 'outline', quiet: 'ghost' } as const)[emphasis]
export const sized = (size: Size, square: boolean) =>
  square
    ? ({ sm: 'icon-sm', md: 'icon', lg: 'icon-lg' } as const)[size]
    : ({ sm: 'sm', md: 'default', lg: 'lg' } as const)[size]
/** shadcn's own destructive button is 3.8:1: under the 4.5 a text needs. */
export const reddened = (tone: Tone, emphasis: Emphasis) =>
  tone !== 'danger'
    ? ''
    : emphasis === 'solid'
      ? 'bg-destructive! text-white! dark:text-black!'
      : 'text-destructive'
/**
 * Reka hears Escape on the window, after whoever listens on the page: it stops here, and `leave` closes. One that
 * cancels a word being composed is the word's: Safari sends it afterwards, with 229 and no `isComposing`.
 */
export const onEscape = (leave: () => void) => (e: KeyboardEvent) => {
  e.stopPropagation()
  if (e.isComposing || e.keyCode === 229) return
  e.preventDefault()
  leave()
}
/** The attributes there is something to say in: an `undefined` would hide what Reka says on the same button. */
export const there = (all: Record<string, string | boolean | null>) =>
  Object.fromEntries(Object.entries(all).filter(([, value]) => value !== null))
