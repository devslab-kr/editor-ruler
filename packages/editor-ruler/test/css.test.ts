import { describe, expect, it, vi } from 'vitest';
import { parseCssIndent, readBlockIndent } from '../src/css';

describe('parseCssIndent', () => {
  it.each([
    ['40px', 40],
    ['-12.5px', -12.5],
    ['36.0pt', 48],
    ['-18pt', -24],
    ['2.54cm', 96],
    ['25.4mm', 96],
    ['1in', 96],
    ['1PC', 16],
    ['0', 0],
    ['40px !important', 40],
  ])('%s is a fixed px size', (value, px) => {
    expect(parseCssIndent(value)).toBe(px);
  });

  it.each([
    '2em',
    '1.5rem',
    '5%',
    'auto',
    'inherit',
    'calc(1em + 4px)',
    'var(--indent)',
    'env(safe-area-inset-left)',
    '40px hanging',
    '2em each-line hanging',
  ])(
    '%s is kept as written',
    (value) => {
      expect(parseCssIndent(value)).toBe(value);
    },
  );

  it.each(['', '40', 'red', 'red;color:blue', '1px;color:red hanging', 'url(x)'])('%j is not an indent', (value) => {
    expect(parseCssIndent(value)).toBeNull();
  });
});

describe('readBlockIndent', () => {
  // What browsers return for the computed text-indent of a 400px wide block.
  it.each([
    ['32px', 32],
    ['-24px', -24],
    ['5%', 20],
    ['-5%', -20],
    ['32px hanging', 32],
    ['5% hanging each-line', 20],
    ['calc(10% + 5px)', 45],
    ['calc(10% - 5.5px)', 34.5],
  ])('a computed text-indent of %s is %d px', (textIndent, px) => {
    const block = document.createElement('p');
    Object.defineProperty(block, 'clientWidth', { value: 420 });
    const spy = vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      marginLeft: '10px',
      marginRight: '0px',
      paddingLeft: '20px',
      paddingRight: '0px',
      textIndent,
    } as CSSStyleDeclaration);
    expect(readBlockIndent(block)).toEqual({ leftMargin: 10, rightMargin: 0, firstLineIndent: px });
    spy.mockRestore();
  });
});
