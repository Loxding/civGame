#!/usr/bin/env node
'use strict';

// Safety check for the bug-review comment pass. For every .tc file changed in the working
// tree (vs HEAD) it verifies two things:
//  1. only comments changed: /* */ and // comments (outside string literals) are stripped
//     from HEAD and from the working copy, and what's left must be identical;
//  2. the project formatter (tools/format-tc.js) would leave the file as it is.
//
// Run from the repo root:  node .claude/skills/bug-review/scripts/check_comment_edits.js
// Exits non-zero if either check fails.

const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const { formatSource } = require(path.resolve('tools/format-tc.js'));
const BACKSLASH = String.fromCharCode(92);

function stripComments(source) {
  let out = '';
  let i = 0;
  let inString = false;
  while (i < source.length) {
    const c = source[i];
    const n = source[i + 1];
    if (inString) {
      out += c;
      if (c === BACKSLASH) { out += n; i += 2; continue; }
      if (c === '"') inString = false;
      i++;
      continue;
    }
    if (c === '"') { inString = true; out += c; i++; continue; }
    if (c === '/' && n === '*') {
      const end = source.indexOf('*/', i + 2);
      i = end < 0 ? source.length : end + 2;
      continue;
    }
    if (c === '/' && n === '/') {
      const end = source.indexOf('\n', i);
      i = end < 0 ? source.length : end;
      continue;
    }
    out += c;
    i++;
  }
  return out.split(/\r?\n/).map(l => l.trimEnd()).filter(l => l.trim() !== '').join('\n');
}

const changed = execSync('git diff --name-only HEAD', { encoding: 'utf8' })
  .split(/\r?\n/)
  .filter(f => f.endsWith('.tc') && fs.existsSync(f));

let problems = 0;

for (const file of changed) {
  let head;
  try {
    head = execSync(`git show HEAD:"${file}"`, { encoding: 'utf8' });
  } catch {
    head = ''; // new file: everything in it is new, so the comment-only check will flag its code
  }
  const current = fs.readFileSync(file, 'utf8');

  if (stripComments(head) !== stripComments(current)) {
    problems++;
    console.log(`CODE CHANGED   ${file}`);
  }

  if (formatSource(current) !== current) {
    problems++;
    const have = current.split(/\r?\n/);
    const want = formatSource(current).split(/\r?\n/);
    const line = have.findIndex((l, k) => l !== want[k]);
    console.log(`NEEDS FORMAT   ${file}:${line + 1}`);
  }
}

console.log(problems
  ? `${problems} problem(s) in ${changed.length} changed .tc file(s)`
  : `${changed.length} changed .tc file(s): comment-only, formatter-clean`);
process.exitCode = problems ? 1 : 0;
