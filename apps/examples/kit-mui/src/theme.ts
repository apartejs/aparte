/** The app's own theme: MUI's default one, light and dark, as CSS variables under `.light` / `.dark`. */
import '@fontsource/roboto/400.css'
import '@fontsource/roboto/500.css'
import { createTheme } from '@mui/material/styles'

export const theme = createTheme({
  cssVariables: { colorSchemeSelector: 'class' },
  colorSchemes: { light: true, dark: true },
})
