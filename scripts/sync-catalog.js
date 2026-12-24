#!/usr/bin/env node
'use strict';
/* Makes server/src/lib/catalog.js (CommonJS) from web/src/lib/catalog.js (the original).
   Run after changing web/src/lib/catalog.js:  node scripts/sync-catalog.js */
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'web', 'src', 'lib', 'catalog.js');
const OUT = path.join(__dirname, '..', 'server', 'src', 'lib', 'catalog.js');

function build(src) {
  const names = [];
  const body = src.replace(/^export (function|const) ([A-Za-z_$][\w$]*)/gm, (m, kind, name) => { names.push(name); return `${kind} ${name}`; });
  return "'use strict';\n/* MADE FROM web/src/lib/catalog.js by scripts/sync-catalog.js – do not edit here. */\n" + body
    + `\nmodule.exports = { ${names.join(', ')} };\n`;
}

if (require.main === module) {
  fs.writeFileSync(OUT, build(fs.readFileSync(SRC, 'utf8')));
  console.log('Wrote', path.relative(process.cwd(), OUT));
}
module.exports = { build, SRC, OUT };
