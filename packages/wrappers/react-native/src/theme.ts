import { createContext, useContext } from 'react';

/** The colours the chat is drawn with. */
export interface AparteTheme {
    /** Behind the thread. */
    background: string;
    /** The person's bubbles, and the field. */
    surface: string;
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
    background: '#f3f1f8', surface: '#fbfafd', text: '#1f1a2b', muted: '#5e566f', border: '#d3cde0',
    accent: '#7a4d08', onAccent: '#ffffff', danger: '#8a1f2d', code: '#e8e4f0',
};
export const aparteDarkTheme: AparteTheme = {
    background: '#15111c', surface: '#201a2a', text: '#f3efe8', muted: '#b8adc8', border: '#3a304a',
    accent: '#e4b160', onAccent: '#15111c', danger: '#ee8790', code: '#2b2338',
};

export const ThemeContext = createContext<AparteTheme>(aparteLightTheme);
export const useTheme = (): AparteTheme => useContext(ThemeContext);
