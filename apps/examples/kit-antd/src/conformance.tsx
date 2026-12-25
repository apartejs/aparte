/**
 * The page the conformance suite drives. The roles are drawn in a StrictMode tree that lends its
 * place on the whole page, as a wrapper does; a component that throws is a real one of React.
 */
import { StrictMode, useRef, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { aparteGlobalConfig } from '@aparte/core'
import '@aparte/core/styles.css'
import { defineKit, type KitProps } from '@aparte/react/kit'
import { startConformance } from '../../../../e2e/kit/harness'
import { useOutlet } from '../../../../packages/wrappers/react/src/internal/outlet'
import { Ant } from './theme'
import { chatRoles, antdKit } from './kit/aparte-kit'
import { antIcons } from './kit/ant-icons'
import './app.css'

aparteGlobalConfig.setIconProvider(antIcons)
const faulty = (when: 'mount' | 'update' | 'click') => defineKit({
  contract: 1, name: `faulty at its ${when}`,
  roles: { ...chatRoles, button: (props: KitProps<'button'>) => {
    if (when === 'mount') throw new Error('faulty at its mount')
    if (when === 'update' && props.label.endsWith('two')) throw new Error('faulty at its update')
    return <chatRoles.button {...props} onAct={when === 'click' ? () => { throw new Error('faulty at a click') } : props.onAct} />
  } },
})

function Lend(): ReactNode { return useOutlet(useRef<HTMLElement>(document.body)) }
flushSync(() => createRoot(document.body.appendChild(document.createElement('div'))).render(<StrictMode><Ant scheme="light"><Lend /></Ant></StrictMode>))
startConformance(antdKit, { faulty })
