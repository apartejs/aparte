// A sheet an element puts on the page itself, when it is drawn: a real `.css` file, read as CSS and
// checked as CSS. Vite inlines it at build time.
declare module '*.css?raw' {
    const css: string;
    export default css;
}
