// Baseline UI rule (#16235): every button that can be disabled says why.
// Part 1 fails on a raw <button disabled=...> anywhere in src/; part 2 pins ReasonButton.

import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ReasonButton } from './ReasonButton';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** 1-based line numbers of every raw `<button ...>` opening tag that sets `disabled`. */
function rawDisabledButtons(source: string): number[] {
  const lines: number[] = [];
  const open = /<button(?=[\s>/])/g;
  for (let m = open.exec(source); m; m = open.exec(source)) {
    let depth = 0;
    let quote = '';
    let top = ''; // the tag with {...} expressions and string values blanked out
    let i = m.index + m[0].length;
    for (; i < source.length; i++) {
      const c = source[i];
      if (quote) {
        if (c === '\\' && depth > 0) i++; // escaped char inside a JS string
        else if (c === quote) quote = '';
      } else if (c === '"' || c === "'" || (c === '`' && depth > 0)) {
        quote = c;
      } else if (c === '{') {
        depth++;
      } else if (c === '}') {
        depth = Math.max(0, depth - 1);
      } else if (c === '>' && depth === 0) {
        break;
      } else if (depth === 0) {
        top += c;
      }
    }
    if (/(^|\s)disabled(?=[\s=/]|$)/.test(top)) {
      lines.push(source.slice(0, m.index).split('\n').length);
    }
    open.lastIndex = i;
  }
  return lines;
}

function* tsxFiles(dir: string): Generator<string> {
  for (const name of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
    const rel = name.replace(/\\/g, '/');
    if (rel.endsWith('.tsx') && !rel.endsWith('.test.tsx')) yield join(dir, rel);
  }
}

describe('raw disabled buttons', () => {
  it('scanner catches multi-line tags and ignores look-alikes', () => {
    expect(rawDisabledButtons('<button\n  disabled={a > b}\n  onClick={() => f()}\n>')).toEqual([1]);
    expect(rawDisabledButtons('x\n<button type="button" disabled>go</button>')).toEqual([2]);
    expect(rawDisabledButtons('<button onClick={() => a > b}>x</button>')).toEqual([]);
    expect(rawDisabledButtons('<button title="not disabled">x</button>')).toEqual([]);
    expect(rawDisabledButtons('<button onClick={() => f("}", 1 > 0)}>x</button>')).toEqual([]);
    expect(rawDisabledButtons('<ReasonButton disabledReason="x">')).toEqual([]);
    expect(rawDisabledButtons('<input disabled={x} />')).toEqual([]);
  });

  it('no src/**/*.tsx uses <button disabled>', () => {
    const src = join(root, 'src');
    const violations: string[] = [];
    for (const file of tsxFiles(src)) {
      const rel = file.slice(root.length + 1).replace(/\\/g, '/');
      if (rel === 'src/components/ReasonButton.tsx') continue;
      for (const line of rawDisabledButtons(readFileSync(file, 'utf8'))) {
        violations.push(`${rel}:${line}`);
      }
    }
    // A greyed-out button must say why: use <ReasonButton disabledReason="..."> instead.
    expect(violations, 'use <ReasonButton disabledReason=...> instead').toEqual([]);
  });
});

describe('ReasonButton', () => {
  const render = (props: Record<string, unknown>) =>
    renderToStaticMarkup(createElement(ReasonButton, { disabledReason: null, ...props }, 'Go'));

  it('disabled: title, visible reason, and aria link', () => {
    const html = render({ disabledReason: 'Nothing to undo' });
    expect(html).toMatch(/<button[^>]*\sdisabled=""/);
    expect(html).toContain('title="Nothing to undo"');
    const span = /<span class="disabled-reason" id="([^"]+)">Nothing to undo<\/span>/.exec(html);
    expect(span).not.toBeNull();
    expect(html).toContain(`aria-describedby="${span![1]}"`);
  });

  it('enabled: no disabled, no span, keeps its own title', () => {
    const html = render({});
    expect(html).not.toMatch(/\sdisabled/);
    expect(html).not.toContain('disabled-reason');
    expect(html).not.toContain('title=');
    expect(render({ title: 'Undo' })).toContain('title="Undo"');
  });

  it('reasonShown: title only, no span', () => {
    const html = render({ disabledReason: 'Locked', reasonShown: true });
    expect(html).toMatch(/<button[^>]*\sdisabled=""/);
    expect(html).toContain('title="Locked"');
    expect(html).not.toContain('disabled-reason');
  });

  it('empty or blank reason throws', () => {
    expect(() => render({ disabledReason: '' })).toThrow();
    expect(() => render({ disabledReason: '  ' })).toThrow();
  });
});
