import fs from 'fs';
import path from 'path';
import { transport } from '../scraper/http.js';

export const fixture = (source, file) =>
    fs.readFileSync(path.join(import.meta.dirname, '../scraper/sources/__fixtures__', source, file), 'utf8');

/** Answer curl calls from a url -> {status, body} table instead of the network. */
export function fakeNetwork(routes) {
    const calls = [];
    transport.curl = async url => {
        calls.push(url);
        for (const [pattern, res] of routes) if (url.includes(pattern)) return typeof res === 'function' ? res(url) : res;
        return { status: 404, body: 'not found' };
    };
    return calls;
}
