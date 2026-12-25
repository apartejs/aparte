/**
 * The chat of the site's `/compose/` page, drawn with MUI: the page and its script are the site's
 * (`apps/docs/src/home/scene.ts`), the kit is this app's. Built by `apps/docs/scripts/build-home-kits.mjs`.
 * The scene writes the chat as a tag: this tree lends it MUI's theme, as the chat of the wrapper would.
 */
import { aparteGlobalConfig } from '@aparte/core'
import '@aparte/core/styles.css'
import { useEffect, useRef, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import CssBaseline from '@mui/material/CssBaseline'
import { ThemeProvider, useColorScheme } from '@mui/material/styles'
import { begin } from '../../../docs/src/home/scene'
import '../../../docs/src/home/scene.css'
import { useOutlet } from '../../../../packages/wrappers/react/src/internal/outlet'
import { muiKit } from './kit/aparte-kit'
import { materialIcons } from './kit/material-icons'
import { theme } from './theme'

const page = document.documentElement
const wanted = (): 'light' | 'dark' => (page.dataset['aparteTheme'] === 'dark' ? 'dark' : 'light')

function Lend(): ReactNode {
  const { setMode } = useColorScheme()
  useEffect(() => {
    const seen = new MutationObserver(() => setMode(wanted()))
    seen.observe(page, { attributeFilter: ['data-aparte-theme'] })
    return () => seen.disconnect()
  }, [setMode])
  return useOutlet(useRef<HTMLElement>(document.body))
}
flushSync(() => createRoot(document.body.appendChild(document.createElement('div'))).render(
  <ThemeProvider theme={theme} defaultMode={wanted()} storageManager={null}><CssBaseline /><Lend /></ThemeProvider>,
))
aparteGlobalConfig.setIconProvider(materialIcons)
void begin(muiKit)
