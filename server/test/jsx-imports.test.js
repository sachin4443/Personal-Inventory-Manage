'use strict';
/* Every component used in a web page (<Name …>) is imported or defined in that file – a missing icon import
   only fails when that part of the page opens, so a plain build does not catch it. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(path.join(dir, d.name)) : d.name.endsWith('.jsx') ? [path.join(dir, d.name)] : []));
}

test('no unknown components in the web pages', () => {
  const missing = [];
  for (const f of files(path.join(__dirname, '..', '..', 'web', 'src'))) {
    const s = fs.readFileSync(f, 'utf8');
    const used = new Set([...s.matchAll(/<([A-Z][A-Za-z0-9]*)[\s/>]/g)].map((m) => m[1]));
    const known = new Set(['React']);
    for (const m of s.matchAll(/import\s+(?:(\w+)\s*,?\s*)?(?:\{([^}]*)\})?\s*from/g)) {
      if (m[1]) known.add(m[1]);
      if (m[2]) for (const n of m[2].split(',')) { const t = n.trim(); if (t) known.add(t.split(' as ').pop().trim()); }
    }
    for (const m of s.matchAll(/(?:function|const|let|class)\s+([A-Z]\w*)/g)) known.add(m[1]);
    // also names that come in as parameters: ({ icon: Icon }), ([k, t, Icon]) =>, ({ Section })
    for (const u of used) if (!known.has(u) && !new RegExp(`\\b\\w+\\s*:\\s*${u}\\b`).test(s) && !new RegExp(`[\\[{(,]\\s*${u}\\s*[\\]},)]`).test(s)) missing.push(`${path.relative(path.join(__dirname, '..', '..'), f)}: <${u}>`);
  }
  assert.deepEqual(missing, []);
});
