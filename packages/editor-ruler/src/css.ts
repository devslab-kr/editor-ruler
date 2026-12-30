import { PX_PER_INCH } from './units';

/** px per absolute CSS unit. Every other unit depends on fonts or layout. */
const ABSOLUTE_UNITS: Record<string, number> = {
  px: 1,
  in: PX_PER_INCH,
  pt: PX_PER_INCH / 72,
  pc: PX_PER_INCH / 6,
  cm: PX_PER_INCH / 2.54,
  mm: PX_PER_INCH / 25.4,
  q: PX_PER_INCH / 101.6,
};

const DIMENSION = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%|[a-z]*)$/i;
const KEYWORD = /^(?:auto|inherit|initial|unset|revert|revert-layer)$/i;
const FUNCTION = /^(?:calc|min|max|clamp|var|env)\([\w\s.,%+\-*/()]*\)$/i;

/**
 * Reads one margin / text-indent value from inline CSS:
 * - an absolute length (`40px`, `36pt`, `1cm`, `0`) → its px number
 * - a value a px number cannot replace (`2em`, `5%`, `auto`, `calc(…)`,
 *   `40px hanging`) → the string itself, so the caller can write it back untouched
 * - anything else → null
 *
 * @internal
 */
export function parseCssIndent(value: string): number | string | null {
  const text = value.replace(/\s*!\s*important\s*$/i, '').trim();
  // text-indent may carry keywords next to its length: `2em hanging each-line`.
  const length = text.replace(/\s+(?:hanging|each-line)(?=\s|$)/gi, '');
  if (length !== text) return parseCssIndent(length) === null ? null : text;
  const match = DIMENSION.exec(text);
  if (match) {
    const amount = Number(match[1]);
    const unit = match[2]!.toLowerCase();
    if (unit === '') return amount === 0 ? 0 : null;
    const factor = ABSOLUTE_UNITS[unit];
    if (factor === undefined) return text;
    return factor === 1 ? amount : Math.round(amount * factor * 1e4) / 1e4;
  }
  return KEYWORD.test(text) || FUNCTION.test(text) ? text : null;
}

/**
 * The rendered margins and first-line indent of a block, in px.
 *
 * @internal
 */
export function readBlockIndent(block: HTMLElement): {
  leftMargin: number;
  rightMargin: number;
  firstLineIndent: number;
} {
  const style = block.ownerDocument.defaultView!.getComputedStyle(block);
  const px = (value: string): number => {
    const parsed = parseCssIndent(value);
    return typeof parsed === 'number' ? parsed : 0;
  };
  // Browsers resolve computed margins to px, but a computed text-indent keeps its
  // percentage (`5%`, `calc(5% + 10px)`) and keywords (`32px hanging`). The
  // percentage refers to the block's own content width.
  const width = () =>
    Math.max(0, block.clientWidth - px(style.paddingLeft) - px(style.paddingRight));
  let firstLineIndent = 0;
  if (!/min\(|max\(|clamp\(/.test(style.textIndent)) {
    for (const [, sign, amount, unit] of style.textIndent.matchAll(
      /([+-]?)\s*(\d*\.?\d+(?:e[+-]?\d+)?)(px|%)/g,
    )) {
      const value = Number(amount) * (unit === '%' ? width() / 100 : 1);
      firstLineIndent += sign === '-' ? -value : value;
    }
  }
  return { leftMargin: px(style.marginLeft), rightMargin: px(style.marginRight), firstLineIndent };
}

/**
 * Distance in px from the inner left edge of the ruler's `mount` to where the
 * editable's text starts (its border and padding included).
 *
 * @internal
 */
export function rulerInset(mount: HTMLElement, editable: HTMLElement): number {
  const style = editable.ownerDocument.defaultView!.getComputedStyle(editable);
  const distance =
    editable.offsetParent === mount.offsetParent
      ? editable.offsetLeft - mount.offsetLeft
      : editable.getBoundingClientRect().left - mount.getBoundingClientRect().left;
  return Math.max(
    0,
    distance - mount.clientLeft + editable.clientLeft + (parseFloat(style.paddingLeft) || 0),
  );
}
