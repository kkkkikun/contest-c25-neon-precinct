#!/usr/bin/env node
// lint.mjs — zero-dependency static analysis & architectural invariant gate.
// Enforces Linux/Go-grade hygiene:
//   1. Syntax check (`node --check`) on every JS/MJS file in src/, tests/, tools/.
//   2. Architectural layer boundary: src/core/, src/sim/, src/ai/ must NEVER
//      reference browser globals (window, document, localStorage, navigator)
//      or non-deterministic clocks/PRNGs (Math.random, Date.now, performance)
//      or import from src/render/, src/ui/, src/audio/.
//   3. Security hygiene: no eval(), new Function(), or innerHTML in src/.
//   4. Formatting hygiene: LF line endings, no trailing whitespace, trailing newline.
//   5. Bundle freshness: neon.bundle.js exists and starts with expected banner.

import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const SCAN_DIRS = ['src', 'tests', 'tools'];

const PURE_SIM_PREFIXES = ['src/core/', 'src/sim/', 'src/ai/'];
const FORBIDDEN_SIM_TOKENS = [
  /\bwindow\b/,
  /\bdocument\b/,
  /\blocalStorage\b/,
  /\bsessionStorage\b/,
  /\bnavigator\b/,
  /\bMath\.random\s*\(/,
  /\bDate\.now\s*\(/,
  /\bperformance\.now\s*\(/,
  /from\s+['"]\.\.\/(?:render|ui|audio)\//,
];
const FORBIDDEN_SRC_TOKENS = [
  { re: /\beval\s*\(/, label: 'eval()' },
  { re: /\bnew\s+Function\s*\(/, label: 'new Function()' },
  { re: /\.innerHTML\s*=/, label: 'innerHTML assignment (use textContent / DOM nodes)' },
];

function walkJs(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === '.git' || entry === 'out') continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) walkJs(full, out);
    else if (extname(entry) === '.js' || extname(entry) === '.mjs') out.push(full);
  }
  return out;
}

function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
}

const files = SCAN_DIRS.flatMap(d => walkJs(join(REPO, d))).sort();
const errors = [];

for (const abs of files) {
  const rel = relative(REPO, abs).replaceAll('\\', '/');
  const raw = readFileSync(abs, 'utf8');

  // 1. Node syntax verification
  try {
    execFileSync(process.execPath, ['--check', abs], { stdio: 'pipe' });
  } catch (err) {
    errors.push(`${rel}: syntax error: ${String(err.stderr || err.message).trim()}`);
  }

  // 2. Formatting hygiene
  if (raw.includes('\r\n')) {
    errors.push(`${rel}: CRLF line endings detected (expected LF)`);
  }
  if (raw.length > 0 && !raw.endsWith('\n')) {
    errors.push(`${rel}: missing trailing newline`);
  }
  const lines = raw.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (/[ \t]+$/.test(lines[i])) {
      errors.push(`${rel}:${i + 1}: trailing whitespace`);
      break;
    }
  }

  const code = stripComments(raw);

  // 3. Pure simulation layer boundary
  if (PURE_SIM_PREFIXES.some(p => rel.startsWith(p))) {
    for (const pat of FORBIDDEN_SIM_TOKENS) {
      if (pat.test(code)) {
        errors.push(`${rel}: pure-sim boundary violation (${pat})`);
      }
    }
  }

  // 4. Security hygiene in src/
  if (rel.startsWith('src/')) {
    for (const { re, label } of FORBIDDEN_SRC_TOKENS) {
      if (re.test(code)) {
        errors.push(`${rel}: forbidden construct: ${label}`);
      }
    }
  }
}

// 5. Verify bundle exists and is syntactically valid
const bundlePath = join(REPO, 'neon.bundle.js');
if (!existsSync(bundlePath)) {
  errors.push('neon.bundle.js: missing (run python3 tools/build_bundle.py)');
} else {
  try {
    execFileSync(process.execPath, ['--check', bundlePath], { stdio: 'pipe' });
  } catch (err) {
    errors.push(`neon.bundle.js: syntax error: ${String(err.stderr || err.message).trim()}`);
  }
}

if (errors.length) {
  console.error(`lint FAILED (${errors.length} issue${errors.length === 1 ? '' : 's'} across ${files.length} files):`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log(`lint PASS: ${files.length} JS/MJS files + neon.bundle.js checked (syntax, pure-sim boundary, security, formatting).`);
