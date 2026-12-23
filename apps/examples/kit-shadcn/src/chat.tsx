/** The chat and its list, written with the wrapper's components: what an app writes. */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { AparteChatImperativeApi, AparteConversationList as List } from '@aparte/core'
import { AparteChat, AparteConversationList, AparteUi, type AparteMessage } from '@aparte/react'
import { startRealChat, type RealChat } from '../../../../e2e/kit/realchat'
import type { AparteKit } from '@aparte/core/kit'

const PICKER = { 'auto-select': true, searchable: true }

/** `onReady` gets what the measures and the gesture tests drive (`window.realchat`). */
export function Chat({ kit, height, onReady }: { kit: AparteKit | null; height: string; onReady?(chat: RealChat): void }): ReactNode {
  const [messages, setMessages] = useState<AparteMessage[]>([])
  const list = useRef<List>(null)
  const chat = useRef<AparteChatImperativeApi>(null)
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return // StrictMode runs an effect twice
    started.current = true
    const real = startRealChat(kit, { drawn: { list: list.current!, chat: chat.current!.getElement()!, setMessages } })
    onReady?.(real)
  }, [kit, onReady])
  const side: CSSProperties = { overflow: 'auto', borderInlineEnd: '1px solid var(--border)', padding: 8 }
  return (
    <div className="chat-page" style={{ display: 'grid', height }}>
      <div className="chat-side" style={side}><AparteConversationList ref={list} /></div>
      <AparteChat ref={chat} messages={messages} onMessagesChange={setMessages} style={{ minWidth: 0, height: '100%' }} toolbar={<AparteUi name="aparte-model-selector" props={PICKER} />} />
    </div>
  )
}
