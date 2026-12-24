#!/usr/bin/env node
'use strict';
/* Makes the CommonJS server copies of shared modules from the web originals:
   web/src/lib/catalog.js → server/src/lib/catalog.js, web/src/lib/roles.js → server/src/lib/roles.js.
   Run after changing one of them:  node scripts/sync-catalog.js */
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'web', 'src', 'lib', 'catalog.js');
const OUT = path.join(__dirname, '..', 'server', 'src', 'lib', 'catalog.js');

const FILES = ['catalog.js', 'roles.js'].map((f) => ({ src: path.join(__dirname, '..', 'web', 'src', 'lib', f), out: path.join(__dirname, '..', 'server', 'src', 'lib', f), name: f }));

function build(src, name = 'catalog.js') {
  const names = [];
  const body = src.replace(/^export (function|const) ([A-Za-z_$][\w$]*)/gm, (m, kind, name) => { names.push(name); return `${kind} ${name}`; });
  return `'use strict';\n/* MADE FROM web/src/lib/${name} by scripts/sync-catalog.js – do not edit here. */\n` + body
    + `\nmodule.exports = { ${names.join(', ')} };\n`;
}

if (require.main === module) {
  for (const f of FILES) { fs.writeFileSync(f.out, build(fs.readFileSync(f.src, 'utf8'), f.name)); console.log('Wrote', path.relative(process.cwd(), f.out)); }
}
module.exports = { build, SRC, OUT, FILES };
