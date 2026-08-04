#!/usr/bin/env node
'use strict';

// Lightweight indentation formatter for Terracotta (.tc) files.
//
// Re-indents each line by brace/bracket depth, using the same rule the
// Terracotta VS Code extension's own indentationRules use for auto-indent
// while typing: a line whose first non-whitespace character is a closing
// bracket (}, ), ]) gets dedented one level before printing. Also trims
// trailing whitespace and collapses runs of blank lines to at most one.
//
// This does NOT touch token spacing, reorder anything, or understand
// Terracotta grammar beyond strings/comments/brackets - it's indentation
// and whitespace only, on purpose, since the language's grammar is still
// young enough that a real AST-aware pretty-printer isn't worth the risk.

const fs = require('fs');
const path = require('path');

const INDENT = '    '; // 4 spaces, matches this project's existing style

function formatSource(source) {
    const hasCRLF = /\r\n/.test(source);
    const eol = hasCRLF ? '\r\n' : '\n';
    const lines = source.split(/\r\n|\r|\n/);
    const out = [];

    let depth = 0;
    let inBlockComment = false;
    let blankRun = 0;

    for (const raw of lines) {
        if (inBlockComment) {
            out.push(raw.replace(/\s+$/, ''));
            if (raw.includes('*/')) inBlockComment = false;
            blankRun = 0;
            continue;
        }

        const trimmed = raw.trim();

        if (trimmed === '') {
            blankRun += 1;
            if (blankRun <= 1) out.push('');
            continue;
        }
        blankRun = 0;

        const { netDelta, startsWithCloser, opensBlockComment } = scanLine(trimmed);

        const lineDepth = Math.max(0, depth - (startsWithCloser ? 1 : 0));
        out.push(INDENT.repeat(lineDepth) + trimmed);

        depth = Math.max(0, depth + netDelta);
        if (opensBlockComment) inBlockComment = true;
    }

    // drop any trailing blank lines, keep exactly one trailing newline
    while (out.length > 0 && out[out.length - 1] === '') out.pop();

    return out.join(eol) + eol;
}

// Scans a single already-trimmed line (not currently inside a block
// comment), respecting string literals, line comments, and block
// comments, to compute bracket depth changes and whether the first
// non-whitespace character is a closing bracket.
function scanLine(line) {
    let net = 0;
    let firstToken = null;
    let i = 0;

    while (i < line.length) {
        const ch = line[i];

        // line comment - rest of line is not code
        if (ch === '/' && line[i + 1] === '/') break;

        // block comment
        if (ch === '/' && line[i + 1] === '*') {
            const end = line.indexOf('*/', i + 2);
            if (end === -1) {
                return { netDelta: net, startsWithCloser: firstToken === 'close', opensBlockComment: true };
            }
            i = end + 2;
            continue;
        }

        // string literal - skip verbatim so brackets inside strings don't count
        if (ch === '"' || ch === "'") {
            const quote = ch;
            i += 1;
            while (i < line.length && line[i] !== quote) {
                if (line[i] === '\\') i += 1; // skip escaped char
                i += 1;
            }
            i += 1; // skip closing quote
            continue;
        }

        if (ch === '{' || ch === '(' || ch === '[') {
            if (firstToken === null) firstToken = 'open';
            net += 1;
            i += 1;
            continue;
        }
        if (ch === '}' || ch === ')' || ch === ']') {
            if (firstToken === null) firstToken = 'close';
            net -= 1;
            i += 1;
            continue;
        }

        if (!/\s/.test(ch) && firstToken === null) firstToken = 'other';
        i += 1;
    }

    return { netDelta: net, startsWithCloser: firstToken === 'close', opensBlockComment: false };
}

function main() {
    const args = process.argv.slice(2);
    if (args.length === 0) {
        console.error('Usage: node tools/format-tc.js <file.tc> [more files...]');
        process.exit(1);
    }

    for (const arg of args) {
        const filePath = path.resolve(arg);
        const original = fs.readFileSync(filePath, 'utf8');
        const formatted = formatSource(original);
        if (formatted !== original) {
            fs.writeFileSync(filePath, formatted, 'utf8');
            console.log(`Formatted ${arg}`);
        } else {
            console.log(`Unchanged ${arg}`);
        }
    }
}

if (require.main === module) {
    main();
}

module.exports = { formatSource };
