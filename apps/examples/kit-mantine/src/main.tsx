/**
 * An app with a chat drawn by its own Mantine components. `?dialog` puts the chat in a `Modal` of
 * the app, `?kit=native` takes the kit away, `?dark` is the dark theme.
 */
import { StrictMode, createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import '@aparte/core/styles.css'
import { defineKit } from '@aparte/react/kit'
import { Modal } from '@mantine/core'
import { followDark } from '../../../../e2e/kit/dark'
import { draws } from '../../../../e2e/kit/realchat'
import { Mantine } from './theme'
import { Chat } from './chat'
import { chatRoles, mantineKit } from './kit/aparte-kit'
import './app.css'

const query = new URLSearchParams(location.search)

/** A context of the app, above the chat: the buttons of the kit read it, which no kit could without the wrapper. */
const Workspace = createContext('nowhere')
const Button: typeof chatRoles.button = (props) => {
  draws.count++
  return <span style={{ display: 'contents' }} data-workspace={useContext(Workspace)}><chatRoles.button {...props} /></span>
}
const kit = query.get('kit') === 'native' ? null : { ...mantineKit, roles: { ...mantineKit.roles, ...defineKit({ contract: 1, name: mantineKit.name, roles: { button: Button } }).roles } }

function App(): ReactNode {
  const [open, setOpen] = useState(true)
  useEffect(() => { document.documentElement.dataset['appDialog'] = query.has('dialog') ? String(open) : 'none' }, [open])
  return (
    <Workspace.Provider value="acme">
      {query.has('dialog') ? (
        <Modal opened={open} onClose={() => setOpen(false)} title="The app's window" size="xl" closeButtonProps={{ 'aria-label': 'Close' }}>
          <Chat kit={kit} height="540px" />
        </Modal>
      ) : <Chat kit={kit} height="100dvh" />}
    </Workspace.Provider>
  )
}
function Themed(): ReactNode {
  const [dark, setDark] = useState(query.has('dark'))
  useEffect(() => followDark(setDark), [])
  return <Mantine scheme={dark ? 'dark' : 'light'}><App /></Mantine>
}
createRoot(document.getElementById('app')!).render(<StrictMode><Themed /></StrictMode>)
