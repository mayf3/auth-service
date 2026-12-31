// Check the actual ES module graph before any approval, listener or database exists.
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const root = process.argv[2];
const members = ['index', 'state-f/approval', 'state-f/protocol', 'state-f/snapshot',
                 'state-f/index', 'wti/index', 'wti/installation'];
const entry = name => pathToFileURL(join(root, name + '.js')).href;
const allowed = new Set(members.map(entry));
const builtins = new Set(['node:fs', 'node:crypto', 'node:https', 'node:http2', 'node:tls']);
const loaded = new Set();
registerHooks({
  resolve(specifier, context, resolve) {
    const result = resolve(specifier, context);
    assert(allowed.has(result.url) || builtins.has(result.url), 'Unexpected runtime import');
    return result;
  },
  load(url, context, load) {
    assert(allowed.has(url) || builtins.has(url));
    if (allowed.has(url)) loaded.add(url);
    return load(url, context);
  },
});
const app = await import(entry('index'));
assert.deepEqual(loaded, allowed);
assert.deepEqual(Object.keys(app).sort(), ['createStateFServer', 'qualification', 'startClosedWti']);
assert.equal(typeof app.startClosedWti, 'function');
assert.equal(typeof app.createStateFServer, 'function');
assert(Object.isFrozen(app.qualification));
assert.deepEqual(app.qualification, {
  kind: 'ENGINEERING_SUBSET', production: false, activationSteps: 0, version: '1.18.0',
  digest: 'ac2bc8c45ef4ef01eaa319da139133ef2ce7e1f503c931c43243eb4a6db3bd9d',
  businessIssuance: false,
});
