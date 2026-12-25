/** The app's own Ant Design: its default theme, light or dark. `ChatTheme` hands it to the chat. */
import type { ReactNode } from 'react'
import { ConfigProvider, theme } from 'antd'
import { ChatTheme } from './kit/aparte-kit'

export const Ant = ({ scheme, children }: { scheme: 'light' | 'dark'; children: ReactNode }): ReactNode => (
  <ConfigProvider theme={{ algorithm: scheme === 'dark' ? theme.darkAlgorithm : theme.defaultAlgorithm }}><ChatTheme />{children}</ConfigProvider>
)
