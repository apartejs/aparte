/**
 * An app with a chat drawn by its own Ant Design components. `?dialog` puts the chat in a `Modal` of
 * the app, `?kit=native` takes the kit away, `?dark` is the dark theme.
 */
import { StrictMode, createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { aparteGlobalConfig } from '@aparte/core'
import '@aparte/core/styles.css'
import { defineKit } from '@aparte/react/kit'
import { Modal } from 'antd'
import { followDark } from '../../../../e2e/kit/dark'
import { draws } from '../../../../e2e/kit/realchat'
import { Ant } from './theme'
import { Chat } from './chat'
import { antIcons } from './kit/ant-icons'
import { antdKit, chatRoles } from './kit/aparte-kit'
import './app.css'

const query = new URLSearchParams(location.search)
aparteGlobalConfig.setIconProvider(antIcons)

/** A context of the app, above the chat: the buttons of the kit read it, which no kit could without the wrapper. */
const Workspace = createContext('nowhere')
const Button: typeof chatRoles.button = (props) => {
  draws.count++
  return <span style={{ display: 'contents' }} data-workspace={useContext(Workspace)}><chatRoles.button {...props} /></span>
}
const kit = query.get('kit') === 'native' ? null : { ...antdKit, roles: { ...antdKit.roles, ...defineKit({ contract: 1, name: antdKit.name, roles: { button: Button } }).roles } }

function App(): ReactNode {
  const [open, setOpen] = useState(true)
  useEffect(() => { document.documentElement.dataset['appDialog'] = query.has('dialog') ? String(open) : 'none' }, [open])
  return (
    <Workspace.Provider value="acme">
      {query.has('dialog') ? (
        <Modal open={open} onCancel={() => setOpen(false)} title="The app's window" width={800} footer={null}>
          <Chat kit={kit} height="540px" />
        </Modal>
      ) : <Chat kit={kit} height="100dvh" />}
    </Workspace.Provider>
  )
}
function Themed(): ReactNode {
  const [dark, setDark] = useState(query.has('dark'))
  useEffect(() => followDark(setDark), [])
  return <Ant scheme={dark ? 'dark' : 'light'}><App /></Ant>
}
createRoot(document.getElementById('app')!).render(<StrictMode><Themed /></StrictMode>)
