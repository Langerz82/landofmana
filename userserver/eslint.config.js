// ESLint (npm run lint): the recommended rules, for Node ES modules.
import js from '@eslint/js';
import globals from 'globals';

export default [
    // shared/ is a link to the repo's shared folder, also used by the clients.
    { ignores: ['node_modules/', 'shared/'] },
    js.configs.recommended,
    {
        files: ['**/*.js', '**/*.mjs'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            globals: { ...globals.node }
        },
        rules: {
            // Unused function parameters and catch bindings are fine (they
            // document a callback's shape); unused variables and imports are not.
            'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none' }]
        }
    }
];
