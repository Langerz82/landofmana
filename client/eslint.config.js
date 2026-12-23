// ESLint (npm run lint): the recommended rules, for browser ES modules. Same
// setup as gameserver/ and userserver/.
import js from '@eslint/js';
import globals from 'globals';
import { appGlobals, optionalGlobals, pageGlobals } from './eslint.globals.js';

const names = [...Object.keys(pageGlobals), ...Object.keys(appGlobals), ...Object.keys(optionalGlobals)];

export default [
    {
        ignores: [
            'node_modules/',
            // a link to the repo's shared folder, also used by the servers
            'shared/',
            // third-party and generated files, and the old RequireJS build config
            'javascripts/',
            'js/lib/',
            'js/compress.js',
            'js/build.js'
        ]
    },
    js.configs.recommended,
    {
        rules: {
            // Warnings for now: about 80 unused local variables are left over
            // from the ES module conversion. Make this 'error', as on the
            // servers, once they're gone.
            'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none' }],
            'no-empty': ['error', { allowEmptyCatch: true }],
            'no-fallthrough': ['error', { allowEmptyCase: true }],
            // The files' own /* global */ comments repeat names listed here.
            'no-redeclare': ['error', { builtinGlobals: false }],
            // Style only, they don't find bugs here.
            'no-prototype-builtins': 'off',
            'no-useless-escape': 'off'
        }
    },
    {
        files: ['js/**/*.js'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            globals: {
                ...globals.browser,
                ...Object.fromEntries(names.map((name) => [name, 'writable']))
            }
        }
    },
    {
        files: ['*.js', 'test/**/*.js'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            // the tests load the client, which sets these
            globals: { ...globals.node, Types: 'readonly', ItemTypes: 'readonly' }
        }
    }
];
