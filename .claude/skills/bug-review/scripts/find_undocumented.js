#!/usr/bin/env node
'use strict';

// Lists the declarations the bug-review comment pass should document:
//  - every function / process / playerevent / entityevent / gameevent in src/**/*.tc with
//    no doc comment directly above it (the previous non-blank line must close a /** */), and
//  - every global declared in varsOnLoad() (src/vars/onLoad.tc) with no comment above it.
//    A numbered sibling declared right after its twin (MAP_CORNER_1 then MAP_CORNER_2,
//    PlaySpaceCorner1 then PlaySpaceCorner2) shares the twin's comment; anything else
//    needs its own.
//
// Run from the repo root:  node .claude/skills/bug-review/scripts/find_undocumented.js
// Prints only a summary line when everything is documented; exits 1 if anything isn't.

const fs = require('fs');
const path = require('path');

const DECL = /^\s*(function|process|playerevent|entityevent|gameevent)\b\s*("?[\w@-]+"?)/;
const GLOBAL_DECL = /^\s*declare\s+(?:global|saved)\s+("?[^\s:=]+"?)/;

// MAP_CORNER_1 and MAP_CORNER_2 share a stem; MAP_CORNER_1_Y0 doesn't share one with them.
const stem = name => name.replace(/\d+/g, '#');

function walk(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.name.endsWith('.tc')) out.push(full);
  }
  return out;
}

function previousNonBlank(lines, i) {
  let j = i - 1;
  while (j >= 0 && lines[j].trim() === '') j--;
  return j;
}

function isCommentEnd(line) {
  const t = line.trim();
  return t.endsWith('*/') || t.startsWith('//');
}

let missing = 0;

for (const file of walk('src', []).sort()) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  const rel = file.split(path.sep).join('/');

  lines.forEach((line, i) => {
    const m = line.match(DECL);
    if (!m) return;
    const j = previousNonBlank(lines, i);
    if (j < 0 || !lines[j].trim().endsWith('*/')) {
      missing++;
      console.log(`${rel}:${i + 1}: ${m[1]} ${m[2]} has no doc comment`);
    }
  });

  if (rel !== 'src/vars/onLoad.tc') continue;

  // Only the body of varsOnLoad(): from its declaration to the first column-0 closing brace.
  const start = lines.findIndex(l => /^function\s+varsOnLoad\b/.test(l));
  if (start < 0) continue;
  let end = lines.length;
  for (let k = start + 1; k < lines.length; k++) {
    if (lines[k].startsWith('}')) { end = k; break; }
  }

  for (let i = start + 1; i < end; i++) {
    const m = lines[i].match(GLOBAL_DECL);
    if (!m) continue;
    const j = previousNonBlank(lines, i);
    if (j > start && isCommentEnd(lines[j])) continue;          // has its own comment
    const prev = j > start ? lines[j].match(GLOBAL_DECL) : null;
    if (prev && stem(prev[1]) === stem(m[1])) continue;         // numbered twin, covered above
    missing++;
    console.log(`${rel}:${i + 1}: global has no comment: ${lines[i].trim().slice(0, 80)}`);
  }
}

console.log(missing ? `${missing} undocumented declaration(s)` : 'No undocumented declarations.');
process.exitCode = missing ? 1 : 0;
