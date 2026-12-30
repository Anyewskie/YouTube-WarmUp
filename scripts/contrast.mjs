// Checks every text/background pair in the design tokens against WCAG 2.2 AA.
// Usage: node scripts/contrast.mjs
export const TOKENS = {
  dark: {
    bg: '#101012', surface: '#17171A', raised: '#1E1E22', hover: '#26262B',
    line: '#2A2A30', control: '#74747F', ink: '#EDEDEF', muted: '#A8A8B2', faint: '#8F8F9A',
    accent: '#6D55D9', accentText: '#B3A6FF', accentSoft: '#231F38',
    good: '#6FC797', warn: '#DFB366', bad: '#F28B8B',
  },
  light: {
    bg: '#F6F6F7', surface: '#FFFFFF', raised: '#FFFFFF', hover: '#EEEEF1',
    line: '#E1E1E6', control: '#85858F', ink: '#1A1A1E', muted: '#55555F', faint: '#686873',
    accent: '#6248CF', accentText: '#5A41C4', accentSoft: '#EEEBFB',
    good: '#1B7A4B', warn: '#8A5A00', bad: '#B93636',
  },
};
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const ratio = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
let failed = 0;
for (const [mode, t] of Object.entries(TOKENS)) {
  const pairs = [];
  for (const on of ['bg', 'surface', 'raised', 'hover']) {
    for (const text of ['ink', 'muted', 'faint', 'accentText', 'good', 'warn', 'bad']) pairs.push([text, on, 4.5]);
    pairs.push(['control', on, 3]);
  }
  pairs.push(['accentText', 'accentSoft', 4.5], ['ink', 'accentSoft', 4.5]);
  for (const [fg, on, min] of pairs) {
    const value = ratio(t[fg], t[on]);
    if (value < min) { failed++; console.log(`FAIL ${mode} ${fg} on ${on}: ${value.toFixed(2)} (needs ${min})`); }
  }
  if (ratio(t.accent, t.surface) < 3) { failed++; console.log(`FAIL ${mode} chart bars on surface: ${ratio(t.accent, t.surface).toFixed(2)}`); }
  const button = ratio('#FFFFFF', t.accent);
  if (button < 4.5) { failed++; console.log(`FAIL ${mode} white on accent: ${button.toFixed(2)}`); }
}
console.log(failed ? `${failed} pairs failed` : 'All token pairs pass WCAG AA');
process.exitCode = failed ? 1 : 0;
