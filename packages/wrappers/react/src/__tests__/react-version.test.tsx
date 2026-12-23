/**
 * The suite runs on the React it says: 19 by default, 18 with `vitest.react18.config.ts`.
 *
 * Every copy a test can reach is asked — `react`, the `react` that `react-dom` renders with, and the
 * one Testing Library drives. One of them left on 19 would leave the 18 run green and proving nothing.
 */
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import { version as serverVersion } from 'react-dom/server';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

const major = process.env['APARTE_REACT'] === '18' ? /^18\./ : /^19\./;

afterEach(cleanup);

it('is the same major everywhere', () => {
    expect(React.version).toMatch(major);
    expect(ReactDOM.version).toMatch(major);
    expect(serverVersion).toMatch(major);
    // A hook only answers when the React that draws is the React that was imported.
    function Major() { return <i>{React.useState(React.version)[0]}</i>; }
    render(<Major />);
    expect(screen.getByText(major)).toBeTruthy();
});
