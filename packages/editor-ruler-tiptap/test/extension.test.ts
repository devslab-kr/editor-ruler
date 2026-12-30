import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { EditorRuler } from '../src/index';

function pointer(type: string, clientX: number, clientY = 0): MouseEvent {
  return new MouseEvent(type, { clientX, clientY, bubbles: true, cancelable: true });
}

async function makeEditor(content = '<p>Hello world</p><p>Second paragraph</p>') {
  const element = document.createElement('div');
  document.body.appendChild(element);
  const editor = new Editor({
    element,
    extensions: [StarterKit, EditorRuler],
    content,
  });
  // Tiptap v3 emits 'create' asynchronously.
  if (!element.querySelector('.edr-tiptap-mount')) {
    await new Promise<void>((resolve) => {
      editor.on('create', () => resolve());
      setTimeout(resolve, 50);
    });
  }
  // jsdom has no layout; give the editor a real content width.
  Object.defineProperty(editor.view.dom, 'clientWidth', { value: 600 });
  return { editor, element };
}

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('EditorRuler (Tiptap)', () => {
  it('mounts the ruler before the editor DOM', async () => {
    const { editor, element } = await makeEditor();
    const mount = element.querySelector('.edr-tiptap-mount');
    expect(mount).toBeTruthy();
    expect(mount!.querySelector('.edr-ruler')).toBeTruthy();
    expect(mount!.nextElementSibling).toBe(editor.view.dom);
    editor.destroy();
    expect(element.querySelector('.edr-tiptap-mount')).toBeNull();
  });

  it('visible: false starts the ruler hidden; commands toggle it', async () => {
    const element = document.createElement('div');
    document.body.appendChild(element);
    const editor = new Editor({
      element,
      extensions: [StarterKit, EditorRuler.configure({ visible: false })],
      content: '<p>Hi</p>',
    });
    if (!element.querySelector('.edr-tiptap-mount')) {
      await new Promise<void>((resolve) => {
        editor.on('create', () => resolve());
        setTimeout(resolve, 50);
      });
    }

    const mount = element.querySelector('.edr-tiptap-mount') as HTMLElement;
    expect(mount.style.display).toBe('none');
    expect(editor.storage.editorRuler.visible).toBe(false);

    editor.commands.toggleRuler();
    expect(mount.style.display).toBe('');
    expect(editor.storage.editorRuler.visible).toBe(true);

    editor.commands.hideRuler();
    expect(mount.style.display).toBe('none');
    editor.commands.showRuler();
    expect(mount.style.display).toBe('');
    editor.destroy();
  });

  it('vertical: true mounts the vertical ruler; commands toggle it', async () => {
    const element = document.createElement('div');
    document.body.appendChild(element);
    const editor = new Editor({
      element,
      extensions: [StarterKit, EditorRuler.configure({ vertical: true })],
      content: '<p>Hi</p>',
    });
    if (!element.querySelector('.edr-tiptap-mount')) {
      await new Promise<void>((resolve) => {
        editor.on('create', () => resolve());
        setTimeout(resolve, 50);
      });
    }

    expect(element.querySelector('.edr-vwrap .edr-vruler')).toBeTruthy();
    expect(element.querySelector('.edr-vwrap')!.contains(editor.view.dom)).toBe(true);
    expect(editor.storage.editorRuler.verticalVisible).toBe(true);

    editor.commands.toggleVerticalRuler();
    const vmount = element.querySelector('.edr-tiptap-vmount') as HTMLElement;
    expect(vmount.style.display).toBe('none');
    expect(editor.storage.editorRuler.verticalVisible).toBe(false);

    editor.commands.showVerticalRuler();
    expect(vmount.style.display).toBe('');
    editor.destroy();
  });

  it('verticalGutter reserves the strip column and keeps it across toggles', async () => {
    const element = document.createElement('div');
    document.body.appendChild(element);
    const editor = new Editor({
      element,
      extensions: [StarterKit, EditorRuler.configure({ verticalGutter: true })],
      content: '<p>Hi</p>',
    });
    if (!element.querySelector('.edr-tiptap-mount')) {
      await new Promise<void>((resolve) => {
        editor.on('create', () => resolve());
        setTimeout(resolve, 50);
      });
    }

    const vmount = element.querySelector('.edr-tiptap-vmount') as HTMLElement;
    expect(vmount).toBeTruthy();
    expect(vmount.style.visibility).toBe('hidden');
    expect(editor.storage.editorRuler.verticalVisible).toBe(false);

    editor.commands.toggleVerticalRuler(); // show
    expect(vmount.style.visibility).toBe('');
    editor.commands.toggleVerticalRuler(); // hide — gutter stays
    expect(vmount.style.visibility).toBe('hidden');
    expect(vmount.style.display).not.toBe('none');
    editor.destroy();
  });

  it('applies indentation to the current paragraph as portable inline CSS', async () => {
    const { editor, element } = await makeEditor();
    editor.commands.setTextSelection(3);
    const left = element.querySelector('.edr-handle-left') as HTMLElement;
    left.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }));
    expect(editor.getHTML()).toContain('margin-left: 10px');
    expect(editor.getHTML()).not.toContain('Second paragraph</p'.replace('</p', 'style'));
  });

  it('applies to every block in a multi-paragraph selection', async () => {
    const { editor, element } = await makeEditor();
    editor.commands.selectAll();
    const left = element.querySelector('.edr-handle-left') as HTMLElement;
    left.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    const html = editor.getHTML();
    expect(html.match(/margin-left: 1px/g)?.length).toBe(2);
  });

  it('parses existing inline indentation back into attributes', async () => {
    const { editor } = await makeEditor('<p style="margin-left: 40px; text-indent: 12px">Kept</p>');
    const attrs = editor.state.doc.firstChild!.attrs.rulerIndent;
    expect(attrs).toEqual({ marginLeft: 40, textIndent: 12 });
    expect(editor.getHTML()).toContain('margin-left: 40px');
    editor.destroy();
  });

  it('a whole drag gesture is exactly one undo step', async () => {
    const { editor, element } = await makeEditor();
    editor.commands.setTextSelection(3);
    const left = element.querySelector('.edr-handle-left') as HTMLElement;
    left.dispatchEvent(pointer('pointerdown', 0));
    window.dispatchEvent(pointer('pointermove', 30));
    window.dispatchEvent(pointer('pointermove', 60));
    window.dispatchEvent(pointer('pointerup', 60));
    expect(editor.getHTML()).toContain('margin-left: 60px');

    editor.commands.undo();
    expect(editor.getHTML()).not.toContain('margin-left');
    editor.destroy();
  });

  it('creates guides from the ruler without touching the document', async () => {
    const { editor, element } = await makeEditor();
    const rulerRoot = element.querySelector('.edr-ruler') as HTMLElement;
    rulerRoot.dispatchEvent(pointer('pointerdown', 100, 0));
    window.dispatchEvent(pointer('pointerup', 100, 50));
    expect(element.querySelector('.edr-guides .edr-guide-y')).toBeTruthy();
    expect(editor.getHTML()).not.toContain('edr-guide');
    editor.destroy();
  });

  it('a click on a handle changes nothing and adds no undo step', async () => {
    const { editor, element } = await makeEditor(
      '<p style="margin-left: 40px">One</p><p>Two</p>',
    );
    editor.commands.selectAll();
    const before = editor.getHTML();
    let updates = 0;
    editor.on('update', () => updates++);
    const left = element.querySelector('.edr-handle-left') as HTMLElement;
    left.dispatchEvent(pointer('pointerdown', 40));
    window.dispatchEvent(pointer('pointerup', 40));
    expect(editor.getHTML()).toBe(before);
    expect(updates).toBe(0);
    expect(editor.can().undo()).toBe(false);
    editor.destroy();
  });

  it('converts absolute lengths to px on load', async () => {
    const { editor } = await makeEditor(
      '<p style="margin-left: 36pt; margin-right: 1in; text-indent: -18pt">Word paste</p>',
    );
    expect(editor.state.doc.firstChild!.attrs.rulerIndent).toEqual({
      marginLeft: 48,
      marginRight: 96,
      textIndent: -24,
    });
    editor.destroy();
  });

  it('writes font- and layout-relative values back untouched', async () => {
    const { editor } = await makeEditor(
      '<p style="margin-left: 2em; margin-right: auto; text-indent: 5%">Kept</p>',
    );
    const style = 'margin-left: 2em; margin-right: auto; text-indent: 5%';
    expect(editor.getHTML()).toContain(style);
    // …and through a JSON round trip.
    editor.commands.setContent(editor.getJSON());
    expect(editor.getHTML()).toContain(style);
    editor.destroy();
  });

  it('starts from the rendered size of a relative value and replaces only that value', async () => {
    const { editor, element } = await makeEditor(
      '<p style="margin-left: 2em; margin-right: 3em">Kept</p>',
    );
    const real = window.getComputedStyle.bind(window);
    const spy = vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) =>
      el.tagName === 'P'
        ? ({ marginLeft: '32px', marginRight: '48px', textIndent: '0px' } as CSSStyleDeclaration)
        : real(el, pseudo),
    );
    const left = element.querySelector('.edr-handle-left') as HTMLElement;
    left.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    expect(editor.getHTML()).toContain('margin-left: 33px; margin-right: 3em');
    expect(editor.state.doc.firstChild!.attrs.rulerIndent).toEqual({
      marginLeft: 33,
      raw: { marginRight: '3em' },
    });
    editor.commands.undo();
    expect(editor.getHTML()).toContain('margin-left: 2em; margin-right: 3em');
    spy.mockRestore();
    editor.destroy();
  });

  it('puts ruler 0 on the text edge in bordered, padded hosts', async () => {
    const { editor, element } = await makeEditor();
    const dom = editor.view.dom as HTMLElement;
    const mount = element.querySelector('.edr-tiptap-mount') as HTMLElement;
    // Both start 16px in because of the parent's padding; the editable has a
    // 2px border and 10px of its own padding.
    Object.defineProperty(mount, 'offsetLeft', { value: 16 });
    Object.defineProperty(dom, 'offsetLeft', { value: 16 });
    Object.defineProperty(dom, 'clientLeft', { value: 2 });
    dom.style.paddingLeft = '10px';
    window.dispatchEvent(new Event('resize'));
    expect(mount.style.paddingLeft).toBe('12px');

    // The guide layer starts at the parent's padding edge instead.
    editor.storage.editorRuler.guides!.set({ x: [100] });
    expect((element.querySelector('.edr-guide-x') as HTMLElement).style.left).toBe('128px');
    editor.destroy();
  });
});
