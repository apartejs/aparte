import { createContext, useContext } from 'react';

/** The colours the chat is drawn with. */
export interface AparteTheme {
    /** Behind the thread. */
    background: string;
    /** The person's bubbles. */
    surface: string;
    /** The message box, and the buttons. */
    field: string;
    text: string;
    /** What is said beside the text: a state, a note, a heading in a table. */
    muted: string;
    border: string;
    /** Links, the Send button, the frame of what waits for the person. */
    accent: string;
    /** On `accent`. */
    onAccent: string;
    danger: string;
    /** Behind code. */
    code: string;
}

export const aparteLightTheme: AparteTheme = {
    background: '#f3f1f8', surface: '#e8e4f0', field: '#fbfafd', text: '#1f1a2b', muted: '#5e566f', border: 'rgba(31,26,43,.11)',
    accent: '#7a4d08', onAccent: '#ffffff', danger: '#b3303f', code: '#fbfafd',
};
export const aparteDarkTheme: AparteTheme = {
    background: '#15111c', surface: '#2b2338', field: '#201a2a', text: '#f3efe8', muted: '#b8adc8', border: 'rgba(243,239,232,.11)',
    accent: '#e4b160', onAccent: '#1a1409', danger: '#ee8790', code: '#201a2a',
};

export const ThemeContext = createContext<AparteTheme>(aparteLightTheme);
export const useTheme = (): AparteTheme => useContext(ThemeContext);
