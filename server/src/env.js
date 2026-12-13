/**
 * Load settings from a .env file (repo root, then server/) into process.env.
 * Values already set in the environment win. Tolerates what Windows editors and
 * PowerShell produce: a UTF-8 BOM, CRLF line endings, quotes, `export ` prefixes
 * and stray spaces around the value.
 */
const fs = require('fs');
const path = require('path');

function parseEnv(text) {
  const out = {};
  for (let line of String(text).replace(/^\uFEFF/, '').split(/\r?\n/)) {
    line = line.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, '').trim(); // inline comment after an unquoted value
    out[m[1]] = v;
  }
  return out;
}

function loadEnv(files = [path.join(__dirname, '..', '..', '.env'), path.join(__dirname, '..', '.env')]) {
  const loaded = [];
  for (const file of files) {
    if (!fs.existsSync(file)) continue;
    const vars = parseEnv(fs.readFileSync(file, 'utf8'));
    for (const [k, v] of Object.entries(vars)) if (process.env[k] === undefined) process.env[k] = v;
    loaded.push(file);
  }
  return loaded;
}

module.exports = { loadEnv, parseEnv };
