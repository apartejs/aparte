/** The chat and its list, written with the wrapper's components: what an app writes. */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import type { AparteChatImperativeApi, AparteConversationList as List } from '@aparte/core'
import type { AparteKit } from '@aparte/core/kit'
import { AparteChat, AparteConversationList, AparteUi, type AparteMessage } from '@aparte/react'
import { startRealChat } from '../../../../e2e/kit/realchat'

const PICKER = { 'auto-select': true, searchable: true }
const SIDE: CSSProperties = { overflow: 'auto', padding: 8 }

export function Chat({ kit, height }: { kit: AparteKit | null; height: string }): ReactNode {
  const [messages, setMessages] = useState<AparteMessage[]>([])
  const list = useRef<List>(null)
  const chat = useRef<AparteChatImperativeApi>(null)
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return // StrictMode runs an effect twice
    started.current = true
    startRealChat(kit, { drawn: { list: list.current!, chat: chat.current!.getElement()!, setMessages } })
  }, [kit])
  return (
    <div className="chat-page" style={{ display: 'grid', height }}>
      <div className="chat-side" style={SIDE}><AparteConversationList ref={list} /></div>
      <AparteChat ref={chat} messages={messages} onMessagesChange={setMessages} style={{ minWidth: 0, height: '100%' }} toolbar={<AparteUi name="aparte-model-selector" props={PICKER} />} />
    </div>
  )
}
