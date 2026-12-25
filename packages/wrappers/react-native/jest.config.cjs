module.exports = {
    preset: 'jest-expo',
    testMatch: ['**/src/__tests__/**/*.test.tsx'],
    setupFilesAfterEnv: ['<rootDir>/src/__tests__/setup.ts'],
    // The first screen of a file is translated while its first test runs.
    testTimeout: 30_000,
    // A test that fails in the middle leaves its chat waiting for a person: the run ends all the same.
    forceExit: true,
    // Published as ES modules: these are translated, everything else is read as it is.
    transformIgnorePatterns: ['/node_modules/(?!(.pnpm|react-native|@react-native|expo|@expo|@aparte|test-renderer))'],
    moduleNameMapper: {
        // Asked for by the translated files of other packages, which pnpm does not give it to.
        '^@babel/runtime/(.*)$': '<rootDir>/node_modules/@babel/runtime/$1',
        // The source imports `./x.js`, which is `./x.ts` here.
        '^(\\.{1,2}/.*)\\.js$': '$1',
    },
};
