// src/index.ts
import { Extension } from "@tiptap/core";
import {
  createGuides,
  createRuler,
  createVRuler,
  parseCssIndent,
  readBlockIndent,
  resolveRulerLabels,
  rulerInset
} from "@devslab/editor-ruler";
var INDENT_STYLES = [
  ["marginLeft", "margin-left"],
  ["marginRight", "margin-right"],
  ["textIndent", "text-indent"]
];
function styleOf(indent) {
  if (!indent) return null;
  const parts = [];
  for (const [key, property] of INDENT_STYLES) {
    if (indent[key] != null) parts.push(`${property}: ${indent[key]}px`);
    else if (indent.raw?.[key]) parts.push(`${property}: ${indent.raw[key]}`);
  }
  return parts.length > 0 ? parts.join("; ") : null;
}
function parseIndent(element) {
  const indent = {};
  for (const [key] of INDENT_STYLES) {
    const value = parseCssIndent(element.style[key]);
    if (typeof value === "number") indent[key] = value;
    else if (value !== null) indent.raw = { ...indent.raw, [key]: value };
  }
  return Object.keys(indent).length > 0 ? indent : null;
}
var EditorRuler = Extension.create({
  name: "editorRuler",
  addOptions() {
    return {
      types: ["paragraph", "heading"],
      visible: true,
      vertical: false,
      verticalGutter: false,
      unit: "cm",
      guides: true,
      guideSnap: 5,
      language: null,
      element: null
    };
  },
  addStorage() {
    return {
      ruler: null,
      guides: null,
      vruler: null,
      host: null,
      visible: true,
      verticalVisible: false,
      setVerticalVisible: null,
      align: null,
      cleanup: null
    };
  },
  addCommands() {
    const setVisible = (storage, visible) => {
      if (!storage.host) return false;
      storage.host.style.display = visible ? "" : "none";
      storage.visible = visible;
      if (visible) {
        storage.align?.();
        storage.ruler?.refresh();
      }
      return true;
    };
    const setVertical = (storage, visible) => {
      if (!storage.setVerticalVisible) return false;
      storage.setVerticalVisible(visible);
      return true;
    };
    const internal = () => this.storage;
    return {
      showRuler: () => () => setVisible(internal(), true),
      hideRuler: () => () => setVisible(internal(), false),
      toggleRuler: () => () => setVisible(internal(), !this.storage.visible),
      showVerticalRuler: () => () => setVertical(internal(), true),
      hideVerticalRuler: () => () => setVertical(internal(), false),
      toggleVerticalRuler: () => () => setVertical(internal(), !this.storage.verticalVisible)
    };
  },
  addGlobalAttributes() {
    return [
      {
        types: this.options.types,
        attributes: {
          rulerIndent: {
            default: null,
            parseHTML: (element) => parseIndent(element),
            renderHTML: (attributes) => {
              const style = styleOf(attributes.rulerIndent);
              return style ? { style } : {};
            }
          }
        }
      }
    ];
  },
  onCreate() {
    const editor = this.editor;
    const options = this.options;
    const storage = this.storage;
    const view = editor.view;
    const dom = view.dom;
    const doc = dom.ownerDocument;
    const win = doc.defaultView;
    let ownsHost = false;
    const host = options.element ?? (() => {
      const m = doc.createElement("div");
      m.className = "edr-tiptap-mount";
      dom.parentElement?.insertBefore(m, dom);
      ownsHost = true;
      return m;
    })();
    const padding = (side) => parseFloat(win.getComputedStyle(dom)[side]) || 0;
    const types = options.types;
    function currentBlocks() {
      const { state } = editor;
      const targets = [];
      state.doc.nodesBetween(state.selection.from, state.selection.to, (node, pos) => {
        if (types.includes(node.type.name)) {
          targets.push({ node, pos });
          return false;
        }
        return true;
      });
      return targets;
    }
    function getMetrics() {
      const contentWidth = Math.max(
        0,
        dom.clientWidth - padding("paddingLeft") - padding("paddingRight")
      );
      const block = currentBlocks()[0];
      const indent = block?.node.attrs.rulerIndent ?? {};
      const el = block && indent.raw ? view.nodeDOM(block.pos) : null;
      const rendered = el?.nodeType === 1 ? readBlockIndent(el) : null;
      return {
        contentWidth,
        leftMargin: indent.marginLeft ?? (indent.raw?.marginLeft ? rendered?.leftMargin : 0) ?? 0,
        rightMargin: indent.marginRight ?? (indent.raw?.marginRight ? rendered?.rightMargin : 0) ?? 0,
        firstLineIndent: indent.textIndent ?? (indent.raw?.textIndent ? rendered?.firstLineIndent : 0) ?? 0
      };
    }
    let gestureBaseline = null;
    function applyIndent(change, addToHistory, baseline) {
      const { state } = editor;
      const tr = state.tr;
      for (const { node, pos } of currentBlocks()) {
        const prev = baseline?.get(pos) ?? node.attrs.rulerIndent ?? {};
        const { raw, ...next } = { ...prev };
        const kept = { ...raw };
        const write = (key, value) => {
          if (value === void 0) return;
          next[key] = value;
          delete kept[key];
        };
        write("marginLeft", change.leftMargin);
        write("marginRight", change.rightMargin);
        write("textIndent", change.firstLineIndent);
        const rulerIndent = Object.keys(kept).length > 0 ? { ...next, raw: kept } : next;
        tr.setNodeMarkup(pos, void 0, { ...node.attrs, rulerIndent });
      }
      if (!tr.docChanged) return;
      if (!addToHistory) tr.setMeta("addToHistory", false);
      view.dispatch(tr);
    }
    function applyChange(change, phase) {
      if (phase === "drag") {
        if (!gestureBaseline) {
          gestureBaseline = new Map(
            currentBlocks().map(({ node, pos }) => [pos, node.attrs.rulerIndent ?? null])
          );
        }
        applyIndent(change, false);
        return;
      }
      if (gestureBaseline) {
        const restore = editor.state.tr;
        for (const { node, pos } of currentBlocks()) {
          if (gestureBaseline.has(pos)) {
            restore.setNodeMarkup(pos, void 0, {
              ...node.attrs,
              rulerIndent: gestureBaseline.get(pos)
            });
          }
        }
        if (restore.docChanged) {
          restore.setMeta("addToHistory", false);
          view.dispatch(restore);
        }
        gestureBaseline = null;
      }
      applyIndent(change, true);
    }
    let guides = null;
    if (options.guides) {
      const container = dom.parentElement ?? host;
      guides = createGuides(container, {
        getOffsetLeft: () => dom.offsetLeft + dom.clientLeft + padding("paddingLeft"),
        getOffsetTop: () => dom.offsetTop + dom.clientTop + padding("paddingTop")
      });
    }
    const align = () => {
      host.style.paddingLeft = `${rulerInset(host, dom)}px`;
    };
    storage.align = align;
    const ruler = createRuler(host, {
      unit: options.unit,
      guideSnap: options.guideSnap,
      getMetrics,
      onChange: applyChange,
      labels: resolveRulerLabels(options.language ?? void 0, doc),
      ...guides ? { guides } : {}
    });
    align();
    let vwrap = null;
    let vmount = null;
    const vGutter = options.verticalGutter === true;
    const ensureVWrap = () => {
      if (vwrap) return;
      const parent = dom.parentElement;
      if (!parent) return;
      vwrap = doc.createElement("div");
      vwrap.className = "edr-vwrap";
      parent.insertBefore(vwrap, dom);
      vmount = doc.createElement("div");
      vmount.className = "edr-tiptap-vmount";
      vwrap.appendChild(vmount);
      vwrap.appendChild(dom);
      vmount.style.paddingTop = `${dom.clientTop + padding("paddingTop")}px`;
      storage.vruler = createVRuler(vmount, {
        unit: ruler.getUnit(),
        ...guides ? { guides } : {},
        getMetrics: () => ({
          // When the editable scrolls itself, clientHeight is the visible
          // viewport, which is exactly what the strip should span.
          contentHeight: Math.max(
            0,
            dom.clientHeight - padding("paddingTop") - padding("paddingBottom")
          )
        })
      });
    };
    const setVerticalVisible = (visible) => {
      ensureVWrap();
      if (!vmount) return;
      if (visible) {
        vmount.style.display = "";
        vmount.style.visibility = "";
        storage.vruler?.refresh();
      } else if (vGutter) {
        vmount.style.visibility = "hidden";
      } else {
        vmount.style.display = "none";
      }
      storage.verticalVisible = visible;
      align();
      ruler.refresh();
      guides?.refresh();
    };
    storage.setVerticalVisible = setVerticalVisible;
    if (options.vertical === true) {
      setVerticalVisible(true);
    } else if (vGutter) {
      ensureVWrap();
      if (vmount) vmount.style.visibility = "hidden";
    }
    const onResize = () => {
      align();
      ruler.refresh();
      storage.vruler?.refresh();
      guides?.refresh();
    };
    win.addEventListener("resize", onResize);
    storage.ruler = ruler;
    storage.guides = guides;
    storage.host = host;
    storage.visible = options.visible !== false;
    if (!storage.visible) host.style.display = "none";
    storage.cleanup = () => {
      win.removeEventListener("resize", onResize);
      ruler.destroy();
      guides?.destroy();
      storage.vruler?.destroy();
      storage.vruler = null;
      storage.setVerticalVisible = null;
      storage.align = null;
      if (vwrap) {
        vwrap.parentElement?.insertBefore(dom, vwrap);
        vwrap.remove();
        vwrap = null;
        vmount = null;
      }
      if (ownsHost) host.remove();
    };
  },
  onSelectionUpdate() {
    this.storage.ruler?.refresh();
  },
  onUpdate() {
    this.storage.ruler?.refresh();
    this.storage.vruler?.refresh();
    this.storage.guides?.refresh();
  },
  onDestroy() {
    this.storage.cleanup?.();
  }
});
var index_default = EditorRuler;
export {
  EditorRuler,
  index_default as default
};
//# sourceMappingURL=index.js.map