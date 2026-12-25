import * as pkg from '../index.js';

test('the package exports these values and no other', () => {
    expect(Object.keys(pkg).sort()).toEqual([
        'AparteChat', 'AparteMarkdown', 'aparteDarkTheme', 'aparteLightTheme', 'keyValueStorage', 'useChatMessage', 'useChatSession', 'useSessionSnapshot',
    ]);
});
