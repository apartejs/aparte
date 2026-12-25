/** The app's own Mantine: its default theme, light or dark. */
import type { ReactNode } from 'react'
import { MantineProvider } from '@mantine/core'
import '@mantine/core/styles.css'

export const Mantine = ({ scheme, children }: { scheme: 'light' | 'dark'; children: ReactNode }): ReactNode => <MantineProvider forceColorScheme={scheme}>{children}</MantineProvider>
