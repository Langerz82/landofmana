// Loads a JSON file for the data/*.js modules and the map/sprite loaders. `path` is relative
// to the page (e.g. 'shared/data/items2.json'), not to this file.
//
// The URL carries the build version (v=) and, for shared/data|maps files, the file's sha1 from
// this build's manifest (h=), so a changed file gets a new URL and the browser can't hand back a
// stale cached copy (e.g. an old map whose door leads somewhere else).
import config from '../config.js';
import { cachedSharedJson, builtinFileHash } from '../net/clientdata.js';

export default async function fetchJson(path) {
    // shared/data/... downloaded from the game server (clientdata.js) wins over
    // this build's own copy
    const cached = cachedSharedJson(path);
    if (cached !== undefined) return cached;

    const params = [];
    const version = config.build ? config.build.version : undefined;
    if (version && path.indexOf('v=' + version) === -1) params.push('v=' + version);
    const shared = /^(?:\.\/)?shared\/((?:data|maps)\/[^?#]+)/.exec(path);
    const sha = shared ? builtinFileHash(shared[1]) : null;
    if (sha) params.push('h=' + sha);
    const url = params.length
        ? path + (path.indexOf('?') === -1 ? '?' : '&') + params.join('&')
        : path;

    const response = await fetch(url);
    if (!response.ok) {
        throw new Error('fetchJson: failed to load "' + path + '": ' + response.status + ' ' + response.statusText);
    }
    try {
        return await response.json();
    } catch (err) {
        throw new Error('fetchJson: "' + path + '" is not valid JSON: ' + err.message);
    }
}
