import { trackDrag } from './drag';
import { ensureStyles } from './styles';

/** 'x' = vertical line positioned along the x axis; 'y' = horizontal line along y. */
export type GuideAxis = 'x' | 'y';

export interface GuideSet {
  x: number[];
  y: number[];
}

export interface GuidesOptions {
  /** Left offset (px) from the container's padding edge (inside its border) to the ruler's 0 point. */
  getOffsetLeft?: () => number;
  /** Top offset (px) from the container's padding edge (inside its border) to the vertical ruler's 0 point. */
  getOffsetTop?: () => number;
  /** Fired after a guide is added, moved, removed, or the set is cleared. */
  onChange?: (guides: GuideSet) => void;
}

export interface Guides {
  element: HTMLElement;
  /** Guide positions in ruler coordinates, sorted per axis. */
  list(): GuideSet;
  set(guides: Partial<GuideSet>): void;
  clear(): void;
  setLocked(locked: boolean): void;
  isLocked(): boolean;
  setVisible(visible: boolean): void;
  isVisible(): boolean;
  /**
   * Start creating a guide from a pointerdown on a ruler strip, following the
   * design-tool convention: the horizontal ruler drags out a *horizontal*
   * guide (axis 'y'), the vertical ruler drags out a *vertical* guide (axis
   * 'x'). Releasing back on the source ruler discards the guide.
   */
  beginCreate(event: PointerEvent, rulerRoot: HTMLElement, axis: GuideAxis): void;
  /** Reposition guides (call when the container's padding/offset changes). */
  refresh(): void;
  destroy(): void;
}

interface GuideEntry {
  axis: GuideAxis;
  pos: number;
  el: HTMLElement;
}

/**
 * Guide lines overlaid on the editor content area — the drag-out-of-the-ruler
 * pattern from design tools. Purely visual: guides never touch the document
 * HTML.
 */
export function createGuides(container: HTMLElement, options: GuidesOptions = {}): Guides {
  const doc = container.ownerDocument;
  ensureStyles(doc);

  const win = doc.defaultView!;
  const abort = new AbortController();
  const { signal } = abort;

  if (win.getComputedStyle(container).position === 'static') {
    container.style.position = 'relative';
  }

  const layer = doc.createElement('div');
  layer.className = 'edr-guides';
  container.appendChild(layer);

  const guides: GuideEntry[] = [];
  let locked = false;
  let visible = true;

  const offsetLeft = () => options.getOffsetLeft?.() ?? 0;
  const offsetTop = () => options.getOffsetTop?.() ?? 0;

  function notify(): void {
    options.onChange?.(list());
  }

  function list(): GuideSet {
    const sorted = (axis: GuideAxis) =>
      guides
        .filter((g) => g.axis === axis)
        .map((g) => g.pos)
        .sort((a, b) => a - b);
    return { x: sorted('x'), y: sorted('y') };
  }

  function position(entry: GuideEntry): void {
    if (entry.axis === 'x') entry.el.style.left = `${offsetLeft() + entry.pos}px`;
    else entry.el.style.top = `${offsetTop() + entry.pos}px`;
  }

  function makeGuideEl(axis: GuideAxis, temp = false): HTMLElement {
    const el = doc.createElement('div');
    el.className = `edr-guide edr-guide-${axis}${temp ? ' edr-guide-temp' : ''}`;
    layer.appendChild(el);
    return el;
  }

  /**
   * When the container itself scrolls, `inset: 0` covers only the first
   * viewport. Stretch the layer over the whole scrolled content, measured
   * without the layer so it can shrink again.
   */
  function fitLayer(): void {
    layer.style.height = '';
    layer.style.width = '';
    layer.style.display = 'none';
    const { scrollHeight, scrollWidth } = container;
    layer.style.display = visible ? '' : 'none';
    if (scrollHeight > container.clientHeight) layer.style.height = `${scrollHeight}px`;
    if (scrollWidth > container.clientWidth) layer.style.width = `${scrollWidth}px`;
  }

  function addGuide(axis: GuideAxis, pos: number): GuideEntry {
    const entry: GuideEntry = { axis, pos: Math.max(0, pos), el: makeGuideEl(axis) };
    position(entry);
    wireGuideDrag(entry);
    guides.push(entry);
    return entry;
  }

  function removeGuide(entry: GuideEntry): void {
    entry.el.remove();
    const i = guides.indexOf(entry);
    if (i >= 0) guides.splice(i, 1);
  }

  function wireGuideDrag(entry: GuideEntry): void {
    entry.el.addEventListener(
      'pointerdown',
      (down: PointerEvent) => {
        if (locked) return;
        down.preventDefault();
        down.stopPropagation();
        const start = entry.axis === 'x' ? down.clientX : down.clientY;
        const startPos = entry.pos;
        const scroll = () => (entry.axis === 'x' ? container.scrollLeft : container.scrollTop);
        const startScroll = scroll();
        const containerRect = container.getBoundingClientRect();
        trackDrag(win, down, signal, {
          move(move) {
            const client = entry.axis === 'x' ? move.clientX : move.clientY;
            entry.pos = Math.max(0, startPos + (client - start) + (scroll() - startScroll));
            position(entry);
          },
          end(up, cancelled) {
            if (cancelled) {
              entry.pos = startPos;
              position(entry);
              return;
            }
            const client = entry.axis === 'x' ? up.clientX : up.clientY;
            // Released back past the container edge on the source-ruler side → delete.
            const edge = entry.axis === 'x' ? containerRect.left : containerRect.top;
            const gone = client !== start && client < edge;
            if (gone) removeGuide(entry);
            if (gone || entry.pos !== startPos) notify();
          },
        });
      },
      { signal },
    );
  }

  return {
    element: layer,
    list,
    set(next: Partial<GuideSet>) {
      for (const g of [...guides]) removeGuide(g);
      for (const x of next.x ?? []) addGuide('x', x);
      for (const y of next.y ?? []) addGuide('y', y);
      if (guides.length > 0) fitLayer();
      notify();
    },
    clear() {
      if (guides.length === 0) return;
      for (const g of [...guides]) removeGuide(g);
      notify();
    },
    setLocked(next: boolean) {
      locked = next;
      layer.classList.toggle('edr-guides-locked', locked);
    },
    isLocked: () => locked,
    setVisible(next: boolean) {
      visible = next;
      layer.style.display = visible ? '' : 'none';
    },
    isVisible: () => visible,
    beginCreate(event: PointerEvent, rulerRoot: HTMLElement, axis: GuideAxis) {
      if (locked || !visible) return;
      event.preventDefault();
      const rulerRect = rulerRoot.getBoundingClientRect();
      const containerRect = container.getBoundingClientRect();
      fitLayer();
      const temp = makeGuideEl(axis, true);
      // Guides live in the container's scrolled content, inside its border.
      const posFrom = (clientX: number, clientY: number) =>
        Math.max(
          0,
          axis === 'x'
            ? clientX - containerRect.left - container.clientLeft + container.scrollLeft - offsetLeft()
            : clientY - containerRect.top - container.clientTop + container.scrollTop - offsetTop(),
        );
      let pos = posFrom(event.clientX, event.clientY);
      const place = () => {
        if (axis === 'x') temp.style.left = `${offsetLeft() + pos}px`;
        else temp.style.top = `${offsetTop() + pos}px`;
      };
      place();
      trackDrag(win, event, signal, {
        move(move) {
          pos = posFrom(move.clientX, move.clientY);
          place();
        },
        end(up, cancelled) {
          temp.remove();
          // Commit only when released past the source ruler, over the content.
          const committed =
            !cancelled &&
            (axis === 'y' ? up.clientY > rulerRect.bottom : up.clientX > rulerRect.right);
          if (committed) {
            addGuide(axis, pos);
            notify();
          }
        },
      });
    },
    refresh() {
      if (guides.length > 0) fitLayer();
      for (const g of guides) position(g);
    },
    destroy() {
      abort.abort();
      layer.remove();
      guides.length = 0;
    },
  };
}
