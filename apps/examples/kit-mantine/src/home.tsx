/**
 * The chat of the site's `/compose/` page, drawn with Mantine: the page and its script are the site's
 * (`apps/docs/src/home/scene.ts`), the kit is this app's. Built by `apps/docs/scripts/build-home-kits.mjs`.
 * The scene writes the chat as a tag: this tree lends it Mantine's theme, as the chat of the wrapper would.
 */
import '@aparte/core/styles.css'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { begin } from '../../../docs/src/home/scene'
import '../../../docs/src/home/scene.css'
import { useOutlet } from '../../../../packages/wrappers/react/src/internal/outlet'
import { Mantine } from './theme'
import { mantineKit } from './kit/aparte-kit'

const page = document.documentElement
const wanted = (): 'light' | 'dark' => (page.dataset['aparteTheme'] === 'dark' ? 'dark' : 'light')

function Lend(): ReactNode { return useOutlet(useRef<HTMLElement>(document.body)) }
function App(): ReactNode {
  const [scheme, setScheme] = useState(wanted)
  useEffect(() => {
    const seen = new MutationObserver(() => setScheme(wanted()))
    seen.observe(page, { attributeFilter: ['data-aparte-theme'] })
    return () => seen.disconnect()
  }, [])
  return <Mantine scheme={scheme}><Lend /></Mantine>
}
flushSync(() => createRoot(document.body.appendChild(document.createElement('div'))).render(<App />))
void begin(mantineKit)
