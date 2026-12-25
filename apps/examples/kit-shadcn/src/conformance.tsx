/**
 * The page the conformance suite drives. The roles are drawn in a StrictMode tree that lends its
 * place on the whole page, as a wrapper does; a component that throws is a real one of React.
 */
import { StrictMode, useRef, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import '@aparte/core'
import '@aparte/core/styles.css'
import { defineKit, type KitProps } from '@aparte/react/kit'
import { aparteKit, chatRoles } from '@/components/aparte-kit'
import { startConformance } from '../../../../e2e/kit/harness'
import { useOutlet } from '../../../../packages/wrappers/react/src/internal/outlet'
import { myKit } from './start/my-kit'
import './index.css'
import './app.css'

const faulty = (when: 'mount' | 'update' | 'click') => defineKit({
  contract: 1, name: `faulty at its ${when}`,
  roles: { ...chatRoles, button: (props: KitProps<'button'>) => {
    if (when === 'mount') throw new Error('faulty at its mount')
    if (when === 'update' && props.label.endsWith('two')) throw new Error('faulty at its update')
    return <chatRoles.button {...props} onAct={when === 'click' ? () => { throw new Error('faulty at a click') } : props.onAct} />
  } },
})

function Lend(): ReactNode { return useOutlet(useRef<HTMLElement>(document.body)) }
flushSync(() => createRoot(document.body.appendChild(document.createElement('div'))).render(<StrictMode><Lend /></StrictMode>))
// `?start`: the kit a reader starts theirs from, instead of this app's.
startConformance(location.search.includes('start') ? myKit : aparteKit, { faulty })
