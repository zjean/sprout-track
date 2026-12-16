#!/usr/bin/env node
// Fork-only (see FORK.md). Lists t('...') keys used in src/ and app/ that are missing
// from en.json: those render untranslated English in every language.
// Usage: node scripts/fork-check-t-keys.js   (exit 1 when keys are missing)
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const en = JSON.parse(fs.readFileSync(path.join(root, 'src/localization/translations/en.json'), 'utf8'));
const missing = new Map();

function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (/\.tsx?$/.test(e.name)) {
      const src = fs.readFileSync(p, 'utf8');
      for (const m of src.matchAll(/\bt\(\s*(['"])((?:\\.|(?!\1).)+)\1\s*[,)]/g)) {
        const key = m[2].replace(/\\(['"\\])/g, '$1');
        if (!(key in en)) missing.set(key, path.relative(root, p));
      }
    }
  }
}
walk(path.join(root, 'src'));
walk(path.join(root, 'app'));

for (const [key, file] of missing) console.log(`${JSON.stringify(key)}\t${file}`);
console.error(`${missing.size} t() key(s) missing from en.json`);
process.exit(missing.size ? 1 : 0);
