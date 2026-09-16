#!/usr/bin/env python3
"""Aligns the `commands = { ... };` table in src/cmds/commandParcer.tc into fixed columns.

Usage: python tools/align-command-table.py [path/to/commandParcer.tc]
Rewrites the file in place.
"""
import re
import sys

FIELDNAMES = ['permLvl', 'description', 'atlases', 'args', 'icon', 'pos']


def split_top_level(s, sep=','):
    parts = []
    depth = 0
    cur = ''
    in_str = False
    i = 0
    while i < len(s):
        c = s[i]
        if in_str:
            cur += c
            if c == chr(92):
                i += 1
                if i < len(s):
                    cur += s[i]
            elif c == '"':
                in_str = False
            i += 1
            continue
        if c == '"':
            in_str = True
            cur += c
            i += 1
            continue
        if c in '{[(':
            depth += 1
            cur += c
            i += 1
            continue
        if c in '}])':
            depth -= 1
            cur += c
            i += 1
            continue
        if c == sep and depth == 0:
            parts.append(cur)
            cur = ''
            i += 1
            continue
        cur += c
        i += 1
    if cur.strip() != '':
        parts.append(cur)
    return parts


def find_table_block(text):
    m = re.search(r'\n(\s*)commands\s*=\s*\{\n', text)
    if not m:
        raise SystemExit('Could not find "commands = {" table')
    body_start = m.end()
    depth = 1
    i = body_start
    while depth > 0:
        if text[i] == '{':
            depth += 1
        elif text[i] == '}':
            depth -= 1
        i += 1
    close_brace_idx = i - 1
    return body_start, close_brace_idx


def parse_entries(block_text):
    entries = []
    for raw in block_text.split('\n'):
        if raw.strip() == '':
            continue
        m = re.match(r'^\s*("(?:[^"\\]|\\.)*")\s*:\s*\{(.*)\}\s*,?\s*$', raw)
        if not m:
            raise SystemExit(f'Could not parse table line: {raw!r}')
        key = m.group(1)
        fields = split_top_level(m.group(2), ',')
        fd = {}
        for f in fields:
            fm = re.match(r'^\s*("(?:[^"\\]|\\.)*")\s*:\s*(.*)$', f, re.S)
            fd[fm.group(1).strip('"')] = fm.group(2).strip()
        entries.append({'key': key, 'fields': fd})
    return entries


def render(entries):
    key_w = max(len(e['key']) for e in entries) + 1

    widths = {}
    for fn in FIELDNAMES:
        w = 0
        for e in entries:
            if fn in e['fields']:
                w = max(w, len(f'"{fn}": {e["fields"][fn]}'))
        widths[fn] = w

    col_start = {}
    running = 0
    for fn in FIELDNAMES:
        col_start[fn] = running
        running += widths[fn] + 2

    out_lines = []
    for e in entries:
        body = ''
        for j, fn in enumerate(FIELDNAMES):
            if fn not in e['fields']:
                continue
            if len(body) < col_start[fn]:
                body += ' ' * (col_start[fn] - len(body))
            text = f'"{fn}": {e["fields"][fn]}'
            is_last_present = all(fn2 not in e['fields'] for fn2 in FIELDNAMES[j + 1:])
            body += text if is_last_present else text + ','
        out_lines.append('    ' + (e['key'] + ':').ljust(key_w) + ' {' + body + '},')

    if out_lines and out_lines[-1].endswith('},'):
        out_lines[-1] = out_lines[-1][:-1]
    return '\n'.join(out_lines)


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else 'src/cmds/commandParcer.tc'
    raw = open(path, 'rb').read()
    newline = b'\r\n' if b'\r\n' in raw else b'\n'
    text = raw.decode('utf-8')
    if newline == b'\r\n':
        text = text.replace('\r\n', '\n')

    start, end = find_table_block(text)
    entries = parse_entries(text[start:end])
    # preserve the original indentation of the closing brace line
    close_indent_end = end
    close_indent_start = end
    while close_indent_start > start and text[close_indent_start - 1] in ' \t':
        close_indent_start -= 1
    close_indent = text[close_indent_start:close_indent_end]

    new_block = render(entries) + '\n' + close_indent
    text = text[:start] + new_block + text[close_indent_end:]

    if newline == b'\r\n':
        text = text.replace('\n', '\r\n')
    open(path, 'wb').write(text.encode('utf-8'))
    print(f'Aligned {len(entries)} command table entries in {path}')


if __name__ == '__main__':
    main()
