import type { PluginTheme } from "@getpaseo/plugin";
import { createElement, Fragment, useEffect, useRef, type ReactNode } from "react";
import { Platform, View } from "react-native";
import { normalizeSelectedText } from "../shared/quote-format";
import type { QuotePluginController } from "./store";

// This plugin typechecks without the DOM library. Declare only the minimal DOM surface used here.
interface DomRect {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface DomStyle {
  position: string;
  top: string;
  left: string;
  zIndex: string;
  display: string;
  alignItems: string;
  gap: string;
  padding: string;
  borderRadius: string;
  border: string;
  backgroundColor: string;
  color: string;
  boxShadow: string;
  fontSize: string;
  fontFamily: string;
  fontWeight: string;
  lineHeight: string;
  cursor: string;
  userSelect: string;
  whiteSpace: string;
  opacity: string;
  pointerEvents: string;
  transition: string;
  outline: string;
  height: string;
  width: string;
  margin: string;
  background: string;
}

interface DomNode {
  nodeType: number;
  nodeValue: string | null;
  parentNode: DomNode | null;
  parentElement: DomElement | null;
  childNodes: ArrayLike<DomNode>;
}

interface DomElement extends DomNode {
  tagName: string;
  textContent: string | null;
  innerHTML: string;
  style: DomStyle;
  disabled?: boolean;
  isConnected?: boolean;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  hasAttribute(name: string): boolean;
  getAttribute(name: string): string | null;
  closest(selector: string): DomElement | null;
  querySelectorAll(selector: string): ArrayLike<DomElement>;
  appendChild(child: DomNode): DomNode;
  remove(): void;
  contains(other: unknown): boolean;
  getBoundingClientRect(): DomRect;
  addEventListener(type: string, listener: (event: DomEvent) => void, options?: boolean): void;
  removeEventListener(type: string, listener: (event: DomEvent) => void, options?: boolean): void;
}

interface DomEvent {
  type: string;
  key?: string;
  target: unknown;
  preventDefault(): void;
  stopPropagation(): void;
}

interface DomRange {
  collapsed: boolean;
  startContainer: DomNode;
  endContainer: DomNode;
  commonAncestorContainer: DomNode;
  cloneRange(): DomRange;
  cloneContents(): DomNode;
  intersectsNode(node: unknown): boolean;
  setStartBefore(node: unknown): void;
  setEndAfter(node: unknown): void;
  getBoundingClientRect(): DomRect;
  getClientRects(): ArrayLike<DomRect>;
}

interface DomSelection {
  isCollapsed: boolean;
  rangeCount: number;
  getRangeAt(index: number): DomRange;
  removeAllRanges(): void;
  addRange(range: DomRange): void;
  toString(): string;
}

declare const document: {
  body: DomElement | null;
  createElement(tag: string): DomElement;
  querySelectorAll(selector: string): ArrayLike<DomElement>;
  addEventListener(type: string, listener: (event: DomEvent) => void, capture?: boolean): void;
  removeEventListener(type: string, listener: (event: DomEvent) => void, capture?: boolean): void;
};

declare const window: {
  innerWidth: number;
  innerHeight: number;
  getSelection(): DomSelection | null;
  getComputedStyle?(element: DomElement): { display?: string; visibility?: string; opacity?: string };
  addEventListener(type: string, listener: (event: DomEvent) => void, capture?: boolean): void;
  removeEventListener(type: string, listener: (event: DomEvent) => void, capture?: boolean): void;
};

const TOOLBAR_ATTR = "data-paseo-quote-toolbar";
const CHAT_SCROLL_SELECTOR = '[data-testid="agent-chat-scroll"]';
const EXPLORER_SELECTOR = '[data-testid="workspace-explorer-sidebar"]';
const MATH_HOST_ATTR = "data-paseo-math-tex";
const MATH_SRC_ATTR = "data-paseo-math-src";
const PASEO_MATH_SOURCE_ATTR = "data-paseo-markdown-math-source";
const PASEO_COPY_IGNORE_ATTR = "data-paseo-markdown-copy-ignore";

const QUOTE_SVG =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"/><path d="M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"/></svg>';

const SIDE_CHAT_SVG =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v6"/><path d="M9 10h6"/></svg>';

const APPEND_SIDE_SVG =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>';

const PARENT_SVG =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>';

const workspaceAnchors = new Map<DomElement, string>();

function resolveHostElement(value: unknown): DomElement | null {
  if (value == null || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (typeof record.getBoundingClientRect === "function") {
    return value as DomElement;
  }
  for (const key of ["_nativeNode", "_node"]) {
    const nested = record[key];
    if (
      nested &&
      typeof nested === "object" &&
      typeof (nested as DomElement).getBoundingClientRect === "function"
    ) {
      return nested as DomElement;
    }
  }
  return null;
}

function isElementVisible(el: DomElement): boolean {
  if (el.isConnected === false) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  if (el.closest('[aria-hidden="true"]')) return false;
  if (typeof window.getComputedStyle === "function") {
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") {
      return false;
    }
  }
  return true;
}

function ancestorChain(node: DomNode | null): DomElement[] {
  const chain: DomElement[] = [];
  let cur: DomNode | null = node;
  while (cur) {
    if (cur.nodeType === 1) {
      chain.push(cur as DomElement);
    }
    cur = cur.parentElement ?? cur.parentNode ?? null;
  }
  return chain;
}

function resolveWorkspaceForElement(target: DomElement): string | null {
  if (workspaceAnchors.size === 0) return null;

  const targetAncestors = ancestorChain(target);
  const ancestorDepth = new Map<DomElement, number>();
  for (let i = 0; i < targetAncestors.length; i += 1) {
    ancestorDepth.set(targetAncestors[i], i);
  }

  let bestWorkspaceId: string | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  let visibleFallback: string | null = null;

  for (const [anchorEl, workspaceId] of workspaceAnchors.entries()) {
    if (anchorEl.isConnected === false) {
      workspaceAnchors.delete(anchorEl);
      continue;
    }
    const visible = isElementVisible(anchorEl);
    if (visible && !visibleFallback) {
      visibleFallback = workspaceId;
    }

    // Find lowest common ancestor depth between target and workspace header anchor.
    let depth = 0;
    let cur: DomElement | null = anchorEl;
    while (cur) {
      const targetIdx = ancestorDepth.get(cur);
      if (targetIdx !== undefined) {
        const score = (visible ? 0 : 10000) + targetIdx + depth;
        if (score < bestScore) {
          bestScore = score;
          bestWorkspaceId = workspaceId;
        }
        break;
      }
      cur = cur.parentElement;
      depth += 1;
    }
  }

  if (bestWorkspaceId) return bestWorkspaceId;
  if (visibleFallback) return visibleFallback;
  return workspaceAnchors.size === 1 ? Array.from(workspaceAnchors.values())[0] : null;
}

function asElement(node: DomNode | null): DomElement | null {
  if (!node) return null;
  if (node.nodeType === 1) return node as DomElement;
  return node.parentElement ?? null;
}

function findAncestorWithAttr(node: DomNode | null, attr: string): DomElement | null {
  let current: DomNode | null = node;
  while (current) {
    if (current.nodeType === 1) {
      const el = current as DomElement;
      if (el.hasAttribute(attr)) return el;
    }
    current = current.parentNode ?? current.parentElement ?? null;
  }
  return null;
}

function isEditableOrChrome(el: DomElement | null): boolean {
  if (!el) return true;
  if (el.closest(`[${TOOLBAR_ATTR}]`)) return true;
  if (el.closest('input, textarea, [contenteditable="true"], [role="textbox"]')) return true;
  if (el.closest('button, [role="button"]')) return true;
  return false;
}

function computeMainChatScrollOrder(scrollEl: DomElement): {
  inExplorer: boolean;
  mainChatIndex: number;
  mainChatCount: number;
} {
  const inExplorer = scrollEl.closest(EXPLORER_SELECTOR) !== null;
  if (inExplorer) {
    return { inExplorer: true, mainChatIndex: -1, mainChatCount: 0 };
  }

  const all = document.querySelectorAll(CHAT_SCROLL_SELECTOR);
  const visibleMain: { el: DomElement; rect: DomRect }[] = [];
  for (let i = 0; i < all.length; i += 1) {
    const candidate = all[i];
    if (candidate.closest(EXPLORER_SELECTOR)) continue;
    if (!isElementVisible(candidate)) continue;
    visibleMain.push({ el: candidate, rect: candidate.getBoundingClientRect() });
  }

  // Reading order: top-to-bottom (with small tolerance for aligned split headers), then left-to-right.
  visibleMain.sort((a, b) => {
    if (Math.abs(a.rect.top - b.rect.top) > 24) return a.rect.top - b.rect.top;
    return a.rect.left - b.rect.left;
  });

  const mainChatIndex = visibleMain.findIndex((entry) => entry.el === scrollEl);
  return {
    inExplorer: false,
    mainChatIndex,
    mainChatCount: visibleMain.length,
  };
}

/**
 * Extracts clean text from a live browser Selection range without losing LaTeX from
 * `paseo-math` (`[data-paseo-math-tex]`) or Paseo's KaTeX (`[data-paseo-markdown-math-source]`),
 * while skipping hidden chrome and buttons.
 */
export function extractSelectionTextFromDom(selection: DomSelection, range: DomRange): string {
  const startMath = findAncestorWithAttr(range.startContainer, MATH_HOST_ATTR);
  const endMath = findAncestorWithAttr(range.endContainer, MATH_HOST_ATTR);
  const mathHosts = document.querySelectorAll(`[${MATH_HOST_ATTR}]`);

  let touchesMath = startMath !== null || endMath !== null;
  if (!touchesMath && mathHosts.length > 0) {
    for (let i = 0; i < mathHosts.length; i += 1) {
      if (range.intersectsNode(mathHosts[i])) {
        touchesMath = true;
        break;
      }
    }
  }

  // Fast path: when paseo-math formulas are involved, expand around partially selected
  // math hosts exactly like paseo-math's copy handler so exact LaTeX delimiters are preserved.
  if (touchesMath) {
    const expanded = range.cloneRange();
    if (startMath) expanded.setStartBefore(startMath);
    if (endMath) expanded.setEndAfter(endMath);

    let extracted = "";
    try {
      selection.removeAllRanges();
      selection.addRange(expanded);
      extracted = selection.toString();
    } finally {
      selection.removeAllRanges();
      selection.addRange(range);
    }
    const clean = normalizeSelectedText(extracted);
    if (clean) return clean;
  }

  // Check if the selection contains Paseo native KaTeX or copy-ignored buttons/chrome.
  const fragment = range.cloneContents();
  const hasSpecialNodes = fragmentContainsSpecialNodes(fragment);
  if (!hasSpecialNodes) {
    return normalizeSelectedText(selection.toString());
  }

  const raw = serializeFragmentToText(fragment);
  const cleaned = normalizeSelectedText(raw);
  return cleaned || normalizeSelectedText(selection.toString());
}

function fragmentContainsSpecialNodes(node: DomNode): boolean {
  const children = node.childNodes;
  for (let i = 0; i < children.length; i += 1) {
    const child = children[i];
    if (child.nodeType === 1) {
      const el = child as DomElement;
      const tag = el.tagName?.toLowerCase() ?? "";
      if (
        tag === "button" ||
        el.hasAttribute(PASEO_MATH_SOURCE_ATTR) ||
        el.hasAttribute(PASEO_COPY_IGNORE_ATTR) ||
        el.hasAttribute(MATH_HOST_ATTR) ||
        el.getAttribute("aria-hidden") === "true" ||
        el.getAttribute("role") === "button"
      ) {
        return true;
      }
      if (fragmentContainsSpecialNodes(el)) return true;
    }
  }
  return false;
}

const BLOCK_TAGS = new Set([
  "p",
  "div",
  "pre",
  "blockquote",
  "li",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "tr",
  "section",
  "article",
]);

function serializeFragmentToText(node: DomNode): string {
  if (node.nodeType === 3) {
    return node.nodeValue ?? "";
  }
  if (node.nodeType === 1) {
    const el = node as DomElement;
    const tag = el.tagName?.toLowerCase() ?? "";
    if (
      tag === "button" ||
      el.getAttribute("role") === "button" ||
      el.getAttribute("aria-hidden") === "true" ||
      el.hasAttribute(PASEO_COPY_IGNORE_ATTR) ||
      el.hasAttribute(MATH_SRC_ATTR)
    ) {
      return "";
    }
    const mathTex = el.getAttribute(MATH_HOST_ATTR);
    if (mathTex) return mathTex;

    const paseoMath = el.getAttribute(PASEO_MATH_SOURCE_ATTR);
    if (paseoMath) return paseoMath;

    if (tag === "br") return "\n";

    let inner = "";
    const children = el.childNodes;
    for (let i = 0; i < children.length; i += 1) {
      inner += serializeFragmentToText(children[i]);
    }
    if (BLOCK_TAGS.has(tag) && inner.length > 0 && !inner.endsWith("\n")) {
      return `${inner}\n`;
    }
    return inner;
  }

  let out = "";
  const children = node.childNodes;
  for (let i = 0; i < children.length; i += 1) {
    out += serializeFragmentToText(children[i]);
  }
  return out;
}

export interface WebSelectionSnapshot {
  text: string;
  rect: DomRect;
  workspaceId: string | null;
  inExplorer: boolean;
  mainChatIndex: number;
  mainChatCount: number;
  messageId?: string;
}

function readSelectionCandidate(extractFullText: boolean): WebSelectionSnapshot | null {
  if (Platform.OS !== "web") return null;
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;

  const range = selection.getRangeAt(0);
  if (range.collapsed) return null;

  const startEl = asElement(range.startContainer);
  const endEl = asElement(range.endContainer);
  const commonEl = asElement(range.commonAncestorContainer);
  if (!startEl || !endEl || !commonEl) return null;

  if (isEditableOrChrome(startEl) || isEditableOrChrome(endEl)) return null;

  const startScroll = startEl.closest(CHAT_SCROLL_SELECTOR);
  const endScroll = endEl.closest(CHAT_SCROLL_SELECTOR);
  if (!startScroll || !endScroll || startScroll !== endScroll) return null;

  const rawCheck = selection.toString();
  if (rawCheck.trim().length === 0) return null;

  const rect = getSelectionAnchorRect(range);
  if (!rect || (rect.width === 0 && rect.height === 0)) return null;

  const messageRow =
    startEl.closest("[data-message-id]") ?? commonEl.closest("[data-message-id]");
  const messageId = messageRow?.getAttribute("data-message-id") ?? undefined;

  const order = computeMainChatScrollOrder(startScroll);
  const workspaceId = resolveWorkspaceForElement(startScroll);
  const text = extractFullText
    ? extractSelectionTextFromDom(selection, range)
    : normalizeSelectedText(rawCheck);

  if (!text) return null;
  return {
    text,
    rect,
    workspaceId,
    inExplorer: order.inExplorer,
    mainChatIndex: order.mainChatIndex,
    mainChatCount: order.mainChatCount,
    messageId,
  };
}

function getSelectionAnchorRect(range: DomRange): DomRect | null {
  const rects = range.getClientRects();
  for (let i = 0; i < rects.length; i += 1) {
    const r = rects[i];
    if (r.width > 0 || r.height > 0) {
      return r;
    }
  }
  const bounding = range.getBoundingClientRect();
  if (bounding.width > 0 || bounding.height > 0) return bounding;
  return null;
}

/**
 * Returns the currently highlighted chat excerpt on desktop/web (or null on mobile / no selection).
 */
export function getActiveWebSelection(): WebSelectionSnapshot | null {
  return readSelectionCandidate(true);
}

export function getVisibleWorkspaceId(): string | null {
  if (Platform.OS !== "web") return null;
  for (const [anchorEl, workspaceId] of workspaceAnchors.entries()) {
    if (anchorEl.isConnected === false) {
      workspaceAnchors.delete(anchorEl);
      continue;
    }
    if (isElementVisible(anchorEl)) {
      return workspaceId;
    }
  }
  return workspaceAnchors.size === 1 ? Array.from(workspaceAnchors.values())[0] : null;
}

export function clearWebSelection(): void {
  if (Platform.OS !== "web") return;
  try {
    window.getSelection()?.removeAllRanges();
  } catch {
    // Ignore selection clear error.
  }
}

/**
 * Anchors a workspace's header button in the DOM on web/desktop so the selection toolbar can
 * resolve the visible workspace even when Paseo keeps background workspaces mounted.
 */
export function WebWorkspaceAnchor({
  workspaceId,
  theme,
  controller,
  children,
}: {
  workspaceId: string;
  theme: PluginTheme;
  controller: QuotePluginController | null;
  children: ReactNode;
}) {
  const ref = useRef<unknown>(null);

  useEffect(() => {
    controller?.updateTheme(theme);
    controller?.noteActiveWorkspace(workspaceId);
  }, [controller, theme, workspaceId]);

  useEffect(() => {
    if (Platform.OS !== "web") return;
    const el = resolveHostElement(ref.current);
    if (!el) return;
    workspaceAnchors.set(el, workspaceId);
    return () => {
      workspaceAnchors.delete(el);
    };
  }, [workspaceId]);

  if (Platform.OS !== "web") {
    return createElement(Fragment, null, children);
  }

  return createElement(
    View,
    {
      ref,
      collapsable: false,
      style: { alignItems: "center", justifyContent: "center" },
    } as never,
    children,
  );
}

/**
 * Installs a floating desktop/web selection toolbar above text highlighted in any Paseo
 * agent chat stream. No-op on iOS and Android.
 */
export function installSelectionToolbar(controller: QuotePluginController): () => void {
  if (Platform.OS !== "web" || !document.body) {
    return () => {};
  }

  const toolbar = document.createElement("div");
  toolbar.setAttribute(TOOLBAR_ATTR, "1");
  toolbar.setAttribute("role", "toolbar");
  toolbar.setAttribute("aria-label", "Quote and side chat actions");

  let visible = false;
  let busy = false;
  let pointerDown = false;
  let scheduledTimer: ReturnType<typeof setTimeout> | null = null;
  let currentCandidate: WebSelectionSnapshot | null = null;
  let currentTarget: { workspaceId: string; agentId: string } | null = null;
  let currentOpenSideChatId: string | null = null;
  let currentParentAgentId: string | null = null;

  const quoteBtn = createToolbarButton("Quote", QUOTE_SVG, "Quote selection into next prompt");
  const sideChatBtn = createToolbarButton(
    "Side chat",
    SIDE_CHAT_SVG,
    "Open a context-seeded side chat on this selection",
  );
  const appendSideBtn = createToolbarButton(
    "+ Side",
    APPEND_SIDE_SVG,
    "Quote selection into the open side chat",
  );
  const toParentBtn = createToolbarButton(
    "To parent",
    PARENT_SVG,
    "Quote selection back into the parent chat",
  );

  const divider1 = createDivider();
  const divider2 = createDivider();
  const divider3 = createDivider();

  toolbar.appendChild(quoteBtn);
  toolbar.appendChild(divider1);
  toolbar.appendChild(sideChatBtn);
  toolbar.appendChild(divider2);
  toolbar.appendChild(appendSideBtn);
  toolbar.appendChild(divider3);
  toolbar.appendChild(toParentBtn);

  function applyTheme(theme: PluginTheme): void {
    const c = theme.colors;
    toolbar.style.position = "fixed";
    toolbar.style.zIndex = "99999";
    toolbar.style.display = visible ? "flex" : "none";
    toolbar.style.alignItems = "center";
    toolbar.style.gap = "2px";
    toolbar.style.padding = "3px 4px";
    toolbar.style.borderRadius = "9px";
    toolbar.style.border = `1px solid ${c.border}`;
    toolbar.style.backgroundColor = c.surface1;
    toolbar.style.color = c.foreground;
    toolbar.style.boxShadow =
      "0 8px 24px rgba(0, 0, 0, 0.28), 0 1px 4px rgba(0, 0, 0, 0.16)";
    toolbar.style.fontFamily =
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    toolbar.style.userSelect = "none";

    for (const btn of [quoteBtn, sideChatBtn, appendSideBtn, toParentBtn]) {
      btn.style.color = c.foreground;
      btn.style.background = "transparent";
      btn.style.border = "0";
      btn.style.borderRadius = "6px";
      btn.style.padding = "4px 8px";
      btn.style.alignItems = "center";
      btn.style.gap = "5px";
      btn.style.fontSize = "12px";
      btn.style.fontWeight = "500";
      btn.style.lineHeight = "16px";
      btn.style.cursor = busy ? "wait" : "pointer";
      btn.style.whiteSpace = "nowrap";
      btn.style.outline = "none";
      btn.style.transition = "background-color 110ms ease, opacity 110ms ease";
    }

    for (const div of [divider1, divider2, divider3]) {
      div.style.width = "1px";
      div.style.height = "14px";
      div.style.backgroundColor = c.border;
      div.style.margin = "0 2px";
      div.style.opacity = "0.7";
    }
  }

  function wireHover(btn: DomElement): void {
    btn.addEventListener("mouseenter", () => {
      if (!busy) btn.style.backgroundColor = controller.getTheme().colors.surface2;
    });
    btn.addEventListener("mouseleave", () => {
      btn.style.backgroundColor = "transparent";
    });
    // Prevent mousedown from collapsing the text selection before click runs.
    btn.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
  }

  for (const btn of [quoteBtn, sideChatBtn, appendSideBtn, toParentBtn]) {
    wireHover(btn);
  }

  function setBusyState(nextBusy: boolean, label?: string): void {
    busy = nextBusy;
    for (const btn of [quoteBtn, sideChatBtn, appendSideBtn, toParentBtn]) {
      btn.disabled = nextBusy;
      btn.style.opacity = nextBusy ? "0.6" : "1";
      btn.style.cursor = nextBusy ? "wait" : "pointer";
    }
    sideChatBtn.innerHTML = `${SIDE_CHAT_SVG}<span>${nextBusy && label ? label : "Side chat"}</span>`;
  }

  function hide(): void {
    if (!visible) return;
    visible = false;
    toolbar.style.display = "none";
    currentCandidate = null;
    currentTarget = null;
    currentOpenSideChatId = null;
    currentParentAgentId = null;
  }

  function positionToolbar(rect: DomRect): void {
    toolbar.style.display = "flex";
    toolbar.style.opacity = "0";
    toolbar.style.top = "-9999px";
    toolbar.style.left = "-9999px";

    const box = toolbar.getBoundingClientRect();
    const width = box.width > 0 ? box.width : 176;
    const height = box.height > 0 ? box.height : 32;

    const margin = 8;
    const gap = 8;
    const preferredTop = rect.top - height - gap;
    const top =
      preferredTop >= margin
        ? preferredTop
        : Math.min(window.innerHeight - height - margin, rect.bottom + gap);

    const centerX = rect.left + rect.width / 2;
    const left = Math.max(
      margin,
      Math.min(window.innerWidth - width - margin, centerX - width / 2),
    );

    toolbar.style.top = `${Math.round(top)}px`;
    toolbar.style.left = `${Math.round(left)}px`;
    toolbar.style.opacity = "1";
  }

  function syncButtonVisibility(): void {
    quoteBtn.style.display = "inline-flex";

    const canSideChat = currentTarget !== null;
    divider1.style.display = canSideChat ? "block" : "none";
    sideChatBtn.style.display = canSideChat ? "inline-flex" : "none";

    const showAppendSide = currentOpenSideChatId !== null;
    divider2.style.display = showAppendSide ? "block" : "none";
    appendSideBtn.style.display = showAppendSide ? "inline-flex" : "none";

    const showToParent = currentParentAgentId !== null;
    divider3.style.display = showToParent ? "block" : "none";
    toParentBtn.style.display = showToParent ? "inline-flex" : "none";
  }

  function refreshFromSelection(): void {
    if (busy) return;
    if (!controller.getSettings().floatingToolbar) {
      hide();
      return;
    }

    const candidate = readSelectionCandidate(false);
    if (!candidate) {
      hide();
      return;
    }

    const target = controller.resolveAgentForSelection({
      workspaceId: candidate.workspaceId,
      inExplorer: candidate.inExplorer,
      mainChatIndex: candidate.mainChatIndex,
      mainChatCount: candidate.mainChatCount,
    });

    currentCandidate = candidate;
    currentTarget = target;

    const openSide = target
      ? controller.findOpenSideChatForParent(target.workspaceId, target.agentId, {
          activeOnly: true,
        })
      : null;
    const parentAgent = target ? controller.getParentOfSideChat(target.agentId) : null;

    currentOpenSideChatId = openSide?.agentId ?? null;
    currentParentAgentId = parentAgent?.id ?? null;

    syncButtonVisibility();

    visible = true;
    applyTheme(controller.getTheme());
    positionToolbar(candidate.rect);
  }

  function scheduleRefresh(delayMs = 20): void {
    if (scheduledTimer !== null) clearTimeout(scheduledTimer);
    scheduledTimer = setTimeout(() => {
      scheduledTimer = null;
      if (!pointerDown) refreshFromSelection();
    }, delayMs);
  }

  quoteBtn.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (busy) return;
    const full = readSelectionCandidate(true) ?? currentCandidate;
    if (!full) {
      hide();
      return;
    }
    const target = currentTarget;
    void controller
      .quoteIntoAgentComposer({ agentId: target?.agentId, text: full.text })
      .then((ok) => {
        if (ok) clearWebSelection();
        hide();
      })
      .catch((error) => {
        console.error("[paseo-quote] Failed to quote selection", error);
        hide();
      });
  });

  sideChatBtn.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (busy) return;
    const full = readSelectionCandidate(true) ?? currentCandidate;
    const target = currentTarget;
    if (!full || !target) {
      hide();
      return;
    }
    setBusyState(true, "Opening…");
    void controller
      .createAndOpenSideChat({
        workspaceId: target.workspaceId,
        parentAgentId: target.agentId,
        quotedText: full.text,
        messageId: full.messageId,
      })
      .then(() => {
        clearWebSelection();
      })
      .catch((error) => {
        console.error("[paseo-quote] Failed to open side chat", error);
      })
      .finally(() => {
        setBusyState(false);
        hide();
      });
  });

  appendSideBtn.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (busy || !currentOpenSideChatId || !currentTarget) return;
    const full = readSelectionCandidate(true) ?? currentCandidate;
    if (!full) {
      hide();
      return;
    }
    const targetSideId = currentOpenSideChatId;
    const wsId = currentTarget.workspaceId;
    void controller
      .quoteIntoAgentComposer({ agentId: targetSideId, text: full.text })
      .then((ok) => {
        if (ok) {
          controller.openAgentTab(wsId, targetSideId);
          clearWebSelection();
        }
        hide();
      })
      .catch((error) => {
        console.error("[paseo-quote] Failed to quote into open side chat", error);
        hide();
      });
  });

  toParentBtn.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (busy || !currentParentAgentId || !currentTarget) return;
    const full = readSelectionCandidate(true) ?? currentCandidate;
    if (!full) {
      hide();
      return;
    }
    const parentId = currentParentAgentId;
    const wsId = currentTarget.workspaceId;
    void controller
      .quoteIntoAgentComposer({ agentId: parentId, text: full.text })
      .then((ok) => {
        if (ok) {
          controller.openAgentTab(wsId, parentId);
          clearWebSelection();
        }
        hide();
      })
      .catch((error) => {
        console.error("[paseo-quote] Failed to quote to parent chat", error);
        hide();
      });
  });

  const onMouseDown = (event: DomEvent) => {
    const targetEl = asElement((event.target as DomNode) ?? null);
    if (targetEl?.closest(`[${TOOLBAR_ATTR}]`)) return;
    pointerDown = true;
    hide();
  };

  const onMouseUp = () => {
    pointerDown = false;
    scheduleRefresh(15);
  };

  const onSelectionChange = () => {
    if (pointerDown || busy) return;
    scheduleRefresh(50);
  };

  const onKeyDown = (event: DomEvent) => {
    if (event.key === "Escape") {
      hide();
    }
  };

  const onKeyUp = () => {
    if (!busy) scheduleRefresh(40);
  };

  const onScroll = () => {
    if (visible && !busy) hide();
  };

  syncButtonVisibility();
  applyTheme(controller.getTheme());
  document.body.appendChild(toolbar);

  const unsubscribeTheme = controller.subscribeTheme((nextTheme) => {
    applyTheme(nextTheme);
  });
  const unsubscribeSettings = controller.subscribeSettings((nextSettings) => {
    if (!nextSettings.floatingToolbar) hide();
  });

  document.addEventListener("mousedown", onMouseDown, true);
  document.addEventListener("mouseup", onMouseUp, true);
  document.addEventListener("selectionchange", onSelectionChange, false);
  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("keyup", onKeyUp, false);
  window.addEventListener("scroll", onScroll, true);
  window.addEventListener("resize", onScroll, false);

  return () => {
    if (scheduledTimer !== null) clearTimeout(scheduledTimer);
    unsubscribeTheme();
    unsubscribeSettings();
    document.removeEventListener("mousedown", onMouseDown, true);
    document.removeEventListener("mouseup", onMouseUp, true);
    document.removeEventListener("selectionchange", onSelectionChange, false);
    document.removeEventListener("keydown", onKeyDown, true);
    document.removeEventListener("keyup", onKeyUp, false);
    window.removeEventListener("scroll", onScroll, true);
    window.removeEventListener("resize", onScroll, false);
    toolbar.remove();
  };
}

function createToolbarButton(label: string, svg: string, title: string): DomElement {
  const btn = document.createElement("button");
  btn.setAttribute("type", "button");
  btn.setAttribute("title", title);
  btn.setAttribute("aria-label", title);
  btn.innerHTML = `${svg}<span>${label}</span>`;
  return btn;
}

function createDivider(): DomElement {
  const el = document.createElement("span");
  el.setAttribute("aria-hidden", "true");
  return el;
}
