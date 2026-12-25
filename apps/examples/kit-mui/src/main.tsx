/**
 * An app with a chat drawn by its own MUI components. `?dialog` puts the chat in a `Dialog` of
 * the app, `?kit=native` takes the kit away, `?dark` is the dark theme.
 */
import { StrictMode, createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { aparteGlobalConfig } from '@aparte/core'
import '@aparte/core/styles.css'
import { defineKit } from '@aparte/react/kit'
import CssBaseline from '@mui/material/CssBaseline'
import Dialog from '@mui/material/Dialog'
import DialogContent from '@mui/material/DialogContent'
import DialogTitle from '@mui/material/DialogTitle'
import { ThemeProvider, useColorScheme } from '@mui/material/styles'
import { followDark } from '../../../../e2e/kit/dark'
import { draws } from '../../../../e2e/kit/realchat'
import { Chat } from './chat'
import { chatRoles, muiKit } from './kit/aparte-kit'
import { materialIcons } from './kit/material-icons'
import { theme } from './theme'
import './app.css'

const query = new URLSearchParams(location.search)
aparteGlobalConfig.setIconProvider(materialIcons)

/** A context of the app, above the chat: the buttons of the kit read it, which no kit could without the wrapper. */
const Workspace = createContext('nowhere')
const Button: typeof chatRoles.button = (props) => {
  draws.count++
  return <span style={{ display: 'contents' }} data-workspace={useContext(Workspace)}><chatRoles.button {...props} /></span>
}
const kit = query.get('kit') === 'native' ? null : { ...muiKit, roles: { ...muiKit.roles, ...defineKit({ contract: 1, name: muiKit.name, roles: { button: Button } }).roles } }

function App(): ReactNode {
  const [open, setOpen] = useState(true), { setMode } = useColorScheme()
  useEffect(() => followDark((dark) => setMode(dark ? 'dark' : 'light')), [setMode])
  useEffect(() => { document.documentElement.dataset['appDialog'] = query.has('dialog') ? String(open) : 'none' }, [open])
  return (
    <Workspace.Provider value="acme">
      {query.has('dialog') ? (
        <Dialog open={open} onClose={() => setOpen(false)} maxWidth="md" fullWidth>
          <DialogTitle>The app's window</DialogTitle>
          <DialogContent sx={{ p: 0, overflow: 'hidden' }}><Chat kit={kit} height="540px" /></DialogContent>
        </Dialog>
      ) : <Chat kit={kit} height="100dvh" />}
    </Workspace.Provider>
  )
}
createRoot(document.getElementById('app')!).render(
  <StrictMode>
    <ThemeProvider theme={theme} defaultMode={query.has('dark') ? 'dark' : 'light'} storageManager={null}>
      <CssBaseline />
      <App />
    </ThemeProvider>
  </StrictMode>,
)
