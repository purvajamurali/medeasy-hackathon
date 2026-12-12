/* The design kit's rules, held by tests (client/src/design/README.md). Run: npm --prefix client test */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const tokensCss = readFileSync(new URL('../src/design/tokens.css', import.meta.url), 'utf8');
const kitCss = readFileSync(new URL('../src/design/kit.css', import.meta.url), 'utf8');
const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const kit = strip(kitCss);

const tokens = {};
for (const m of strip(tokensCss).matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) tokens[m[1]] = m[2].trim();

// ---- colour maths (WCAG contrast, OKLCH hue) ----
const rgb = (hex) => {
  const h = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
};
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = (hex) => {
  const [r, g, b] = rgb(hex).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const hue = (hex) => {
  const [r, g, b] = rgb(hex).map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360;
};
const hex = (name) => {
  const v = tokens[name];
  assert.match(v || '', /^#[0-9a-f]{6}$/i, `${name} is a 6-digit hex token`);
  return v;
};

test('kit.css holds no colour literal — every colour comes from a token', () => {
  const literals = kit.match(/#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|(?<![\w.-])(white|black|red|green|blue|orange)(?![\w-])/gi) || [];
  assert.deepEqual(literals, [], `colour literals in kit.css: ${literals.join(', ')}`);
});

test('every variable the kit uses is defined in tokens.css (data variables excepted)', () => {
  const DATA = new Set(['--c', '--c1', '--c2', '--c3', '--c4', '--lvl']);
  const used = new Set([...kit.matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1]));
  const missing = [...used].filter((v) => !(v in tokens) && !DATA.has(v));
  assert.deepEqual(missing, []);
});

test('font sizes in the kit come from the type scale', () => {
  const sizes = [...kit.matchAll(/font-size:\s*([^;]+);/g)].map((m) => m[1].trim()).filter((v) => !/^var\(--text-/.test(v) && v !== 'inherit');
  assert.deepEqual(sizes, []);
});

test('the kit floor exists: type, space, radii, elevation, motion, layers, controls, icons', () => {
  const required = [
    '--text-xs', '--text-sm', '--text-md', '--text-lg', '--text-xl', '--text-2xl', '--text-3xl',
    '--leading-tight', '--leading-body', '--weight-regular', '--weight-semibold', '--weight-bold',
    '--space-1', '--space-2', '--space-3', '--space-4', '--space-6', '--space-8',
    '--radius-md', '--radius-lg', '--radius-pill',
    '--shadow-1', '--shadow-2', '--shadow-3',
    '--duration-fast', '--duration-base', '--ease-out',
    '--z-sticky', '--z-dialog', '--z-toast',
    '--control-h', '--focus-ring',
    '--icon-sm', '--icon-md', '--icon-lg', '--icon-stroke',
    '--font-display', '--font-body',
  ];
  assert.deepEqual(required.filter((t) => !(t in tokens)), []);
  assert.equal(tokens['--control-h'], '44px', 'touch targets are 44px');
});

test('text and controls meet their contrast floors (measured from tokens)', () => {
  const floors = [
    ['--color-ink', '--color-surface', 7],
    ['--color-ink-2', '--color-surface', 7],
    ['--color-ink-2', '--color-page', 7],
    ['--color-ink-3', '--color-page', 4.5],
    ['--color-ink-3', '--color-sunken', 4.5],
    ['--color-accent', '--color-surface', 4.5],
    ['--color-accent', '--color-page', 4.5],
    ['--color-on-accent', '--color-accent', 7],
    ['--color-on-accent', '--color-accent-hover', 7],
    ['--color-accent-hover', '--color-accent-wash', 4.5],
    ['--color-success', '--color-success-wash', 4.5],
    ['--color-warning', '--color-warning-wash', 4.5],
    ['--color-danger', '--color-danger-wash', 4.5],
    ['--color-on-danger', '--color-danger-solid', 4.5],
    ['--color-on-data', '--color-morning', 4.5],
    ['--color-on-data', '--color-afternoon', 4.5],
    ['--color-on-data', '--color-evening', 4.5],
    ['--color-on-data', '--color-night', 4.5],
    ['--color-control-edge', '--color-surface', 3],
    ['--color-focus', '--color-surface', 3],
    ['--color-focus', '--color-page', 3],
    ['--color-call-ink', '--color-call-bg', 7],
    ['--color-call-ink-2', '--color-call-bg', 4.5],
    ['--color-call-now', '--color-call-bg', 4.5],
    ['--color-on-accent', '--color-call-answer', 4.5],
    ['--color-on-accent', '--color-call-hang', 4.5],
  ];
  const fails = floors
    .map(([fg, bg, min]) => [fg, bg, min, contrast(hex(fg), hex(bg))])
    .filter(([, , min, c]) => c < min)
    .map(([fg, bg, min, c]) => `${fg} on ${bg}: ${c.toFixed(2)} < ${min}`);
  assert.deepEqual(fails, []);
});

test('accent tints keep the accent hue (within 8°), and no state shares it', () => {
  const base = hue(hex('--color-accent'));
  for (const t of ['--color-accent-hover', '--color-accent-wash', '--color-accent-wash-strong']) {
    const d = Math.abs(hue(hex(t)) - base);
    assert.ok(Math.min(d, 360 - d) <= 8, `${t} drifts ${d.toFixed(1)}° from the accent`);
  }
  for (const s of ['--color-success', '--color-warning', '--color-danger']) {
    const d = Math.abs(hue(hex(s)) - base);
    assert.ok(Math.min(d, 360 - d) > 40, `${s} is too close in hue to the accent`);
  }
});

test('no truncation: typed text wraps, and the root sets overflow-wrap', () => {
  assert.doesNotMatch(kit, /text-overflow\s*:\s*ellipsis|line-clamp/);
  assert.match(kit, /body\s*\{[^}]*overflow-wrap:\s*anywhere/);
});

test('motion honours prefers-reduced-motion, and the focus ring is set once', () => {
  assert.match(kit, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(kit, /:focus-visible\s*\{\s*outline:\s*var\(--focus-ring\) solid var\(--color-focus\)/);
});

test('a disabled button keeps its variant (only opacity and cursor change)', () => {
  const rule = kit.match(/button:disabled[^{]*\{([^}]*)\}/);
  assert.ok(rule, 'a disabled rule exists');
  assert.doesNotMatch(rule[1], /background|border-color|color:/);
});
