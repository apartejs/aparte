/**
 * An app with a chat drawn by its own shadcn components. `?dialog` puts the chat in a `Dialog` of
 * the app, `?kit=native|aparte` takes the kit away or puts aparté's own, `?dark` is the dark theme.
 */
import { StrictMode, createContext, startTransition, useContext, useEffect, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { aparteGlobalConfig } from '@aparte/core'
// The chat's own sheet: an app with a kit of its own does not load aparté's look.
import '@aparte/core/styles.css'
import { defineKit } from '@aparte/react/kit'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { aparteKit, chatRoles } from '@/components/aparte-kit'
import { draws, type RealChat } from '../../../../e2e/kit/realchat'
import { Chat } from './chat'
import './index.css'
import './app.css'

const query = new URLSearchParams(location.search)
document.documentElement.classList.toggle('dark', query.has('dark'))
if (query.get('kit') === 'aparte') {
  await import('@aparte/kit/styles.css')
  ;(await import('@aparte/kit')).setupAparteKit()
}

/** A context of the app, above the chat: the buttons of the kit read it, which no kit could without the wrapper. */
const Workspace = createContext('nowhere')
const Button: typeof chatRoles.button = (props) => {
  draws.count++
  return <span className="contents" data-workspace={useContext(Workspace)}><chatRoles.button {...props} /></span>
}
const own = aparteGlobalConfig.getKit() ?? null
const kit = { native: null, aparte: own }[query.get('kit') ?? ''] ?? (query.has('kit') ? null : { ...aparteKit, roles: { ...aparteKit.roles, ...defineKit({ contract: 1, name: aparteKit.name, roles: { button: Button } }).roles } })

/** Four hundred milliseconds of rendering, in pieces: a page of the app that is slow to come. */
function Heavy({ n }: { n: number }): ReactNode {
  const until = performance.now() + 4
  while (performance.now() < until) { /* one of a hundred */ }
  return <i hidden data-n={n} />
}
function Page({ page }: { page: number }): ReactNode {
  return <div id="page" data-page={page}>{page > 0 && Array.from({ length: 100 }, (_, n) => <Heavy key={`${page}-${n}`} n={n} />)}</div>
}

function App(): ReactNode {
  const [page, setPage] = useState(0)
  const [open, setOpen] = useState(true)
  useEffect(() => { document.documentElement.dataset['appDialog'] = query.has('dialog') ? String(open) : 'none' }, [open])
  const ready = (real: RealChat): void => {
    real.navigate = async (every) => {
      const box = real.chat.appendChild(document.createElement('div'))
      let n = 0
      const ask = () => ({ label: `Count ${n}`, onAct() {} })
      const { mountButton } = await import('@aparte/core')
      const handle = mountButton(box, ask(), { owner: box })
      await new Promise((r) => setTimeout(r, 100))
      const from = document.getElementById('page')!.dataset['page']
      const start = performance.now()
      const timer = every ? setInterval(() => { n++; handle.update(ask()) }, every) : 0
      startTransition(() => setPage((p) => p + 1))
      while (document.getElementById('page')!.dataset['page'] === from && performance.now() - start < 15_000) await new Promise((r) => setTimeout(r, 5))
      clearInterval(timer)
      const took = performance.now() - start
      handle.destroy()
      box.remove()
      return took
    }
  }
  return (
    <Workspace.Provider value="acme">
      <Page page={page} />
      {query.has('dialog') ? (
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogContent className="sm:max-w-3xl" style={{ height: 620, overflow: 'hidden' }}>
            <DialogTitle>The app's window</DialogTitle>
            <Chat kit={kit} height="540px" onReady={ready} />
          </DialogContent>
        </Dialog>
      ) : <Chat kit={kit} height="100dvh" onReady={ready} />}
    </Workspace.Provider>
  )
}
createRoot(document.getElementById('app')!).render(<StrictMode><App /></StrictMode>)
