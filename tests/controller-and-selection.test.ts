import { afterEach, describe, expect, it, vi } from "vitest";
import { SIDE_CHAT_LABEL, SIDE_CHAT_PARENT_LABEL } from "../shared/contracts";
import { QuotePluginController } from "../client/store";

vi.mock("react-native", () => ({
  Platform: { OS: "web" },
  View: "View",
}));

import { installSelectionToolbar } from "../client/web";

function createFakeClient(
  layoutByWorkspace: Record<string, unknown>,
  composersByAgent: Record<string, unknown>,
  agentEntries: readonly { agent: Record<string, unknown> }[] = [],
) {
  const composersState = new Map<string, { prompt: string; focus: ReturnType<typeof vi.fn>; setPrompt: ReturnType<typeof vi.fn> }>();

  for (const [id, initial] of Object.entries(composersByAgent)) {
    const state = {
      prompt: String((initial as { prompt?: string }).prompt ?? ""),
      focus: vi.fn(async () => {}),
      setPrompt: vi.fn((next: string) => {
        state.prompt = next;
      }),
    };
    composersState.set(id, state);
  }

  return {
    composersState,
    client: {
      workspaceLayout: vi.fn((wsId: string) => ({
        workspaceId: wsId,
        get: () => layoutByWorkspace[wsId] ?? { panes: [], tabs: [], focusedPaneId: null, focusedTabId: null, explorer: { visible: false } },
        open: vi.fn(),
        focus: vi.fn(),
        close: vi.fn(),
        move: vi.fn(),
        closePane: vi.fn(),
        subscribe: vi.fn(() => () => {}),
        explorer: { show: vi.fn(), hide: vi.fn(), toggle: vi.fn() },
      })),
      composers: vi.fn((selector: { agentId?: string; focused?: true }) => {
        if ("agentId" in selector && selector.agentId) {
          const c = composersState.get(selector.agentId);
          return c ? [c] : [];
        }
        const first = composersState.values().next().value;
        return first ? [first] : [];
      }),
      addHeaderButton: vi.fn(() => ({ update: vi.fn(), remove: vi.fn() })),
      addComposerPill: vi.fn(() => ({ update: vi.fn(), remove: vi.fn() })),
      rpc: vi.fn(async () => ({ status: "unavailable" })),
      paseo: {
        workspaces: {
          list: vi.fn(async () => ({
            entries: Object.keys(layoutByWorkspace).map((id) => ({ id })),
            subscription: { subscribe: vi.fn(), release: vi.fn(async () => {}) },
          })),
        },
        agents: {
          list: vi.fn(async () => ({
            entries: agentEntries,
            subscription: { subscribe: vi.fn(), release: vi.fn(async () => {}) },
          })),
          ref: vi.fn(),
        },
      },
    },
  };
}

interface FakeEl {
  tagName: string;
  nodeType: number;
  nodeValue: string | null;
  textContent: string | null;
  innerHTML: string;
  parentNode: FakeEl | null;
  parentElement: FakeEl | null;
  childNodes: FakeEl[];
  style: Record<string, string>;
  attrs: Record<string, string>;
  isConnected: boolean;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  hasAttribute(name: string): boolean;
  getAttribute(name: string): string | null;
  closest(selector: string): FakeEl | null;
  querySelectorAll(selector: string): FakeEl[];
  appendChild(child: FakeEl): FakeEl;
  remove(): void;
  contains(other: unknown): boolean;
  getBoundingClientRect(): { top: number; left: number; right: number; bottom: number; width: number; height: number };
  addEventListener(type: string, listener: (event: unknown) => void): void;
  removeEventListener(type: string, listener: (event: unknown) => void): void;
}

function createFakeElement(tag: string, attrs: Record<string, string> = {}): FakeEl {
  const el: FakeEl = {
    tagName: tag.toUpperCase(),
    nodeType: 1,
    nodeValue: null,
    textContent: "",
    innerHTML: "",
    parentNode: null,
    parentElement: null,
    childNodes: [],
    style: {},
    attrs: { ...attrs },
    isConnected: true,
    setAttribute(name, value) {
      this.attrs[name] = value;
    },
    removeAttribute(name) {
      delete this.attrs[name];
    },
    hasAttribute(name) {
      return name in this.attrs;
    },
    getAttribute(name) {
      return this.attrs[name] ?? null;
    },
    closest(selector) {
      let cur: FakeEl | null = this;
      while (cur) {
        if (selector === '[data-testid="agent-chat-scroll"]' && cur.attrs["data-testid"] === "agent-chat-scroll") {
          return cur;
        }
        if (selector === "[data-paseo-quote-toolbar]" && "data-paseo-quote-toolbar" in cur.attrs) {
          return cur;
        }
        cur = cur.parentElement;
      }
      return null;
    },
    querySelectorAll() {
      return [];
    },
    appendChild(child) {
      child.parentNode = this;
      child.parentElement = this;
      this.childNodes.push(child);
      return child;
    },
    remove() {
      this.isConnected = false;
    },
    contains(other) {
      return other === this || this.childNodes.includes(other as FakeEl);
    },
    getBoundingClientRect() {
      return { top: 100, left: 100, right: 260, bottom: 132, width: 160, height: 32 };
    },
    addEventListener() {},
    removeEventListener() {},
  };
  return el;
}

function installFakeDom() {
  const g = globalThis as Record<string, unknown>;
  const prevDoc = g.document;
  const prevWin = g.window;

  const docListeners = new Map<string, Set<(event: unknown) => void>>();
  const winListeners = new Map<string, Set<(event: unknown) => void>>();
  const body = createFakeElement("body");
  const scroll = createFakeElement("div", { "data-testid": "agent-chat-scroll" });
  const textHost = createFakeElement("p");
  scroll.appendChild(textHost);
  body.appendChild(scroll);

  const selectionRange = {
    collapsed: false,
    startContainer: textHost,
    endContainer: textHost,
    commonAncestorContainer: textHost,
    cloneRange() {
      return this;
    },
    cloneContents() {
      return createFakeElement("div");
    },
    intersectsNode() {
      return false;
    },
    setStartBefore() {},
    setEndAfter() {},
    getBoundingClientRect() {
      return { top: 200, left: 200, right: 320, bottom: 220, width: 120, height: 20 };
    },
    getClientRects() {
      return [{ top: 200, left: 200, right: 320, bottom: 220, width: 120, height: 20 }];
    },
  };

  g.document = {
    body,
    createElement: (tag: string) => createFakeElement(tag),
    querySelectorAll: (selector: string) =>
      selector === '[data-testid="agent-chat-scroll"]' ? [scroll] : [],
    addEventListener(type: string, listener: (event: unknown) => void) {
      const set = docListeners.get(type) ?? new Set();
      set.add(listener);
      docListeners.set(type, set);
    },
    removeEventListener(type: string, listener: (event: unknown) => void) {
      docListeners.get(type)?.delete(listener);
    },
  };

  g.window = {
    innerWidth: 1200,
    innerHeight: 800,
    getSelection: () => ({
      isCollapsed: false,
      rangeCount: 1,
      getRangeAt: () => selectionRange,
      removeAllRanges() {},
      addRange() {},
      toString: () => "highlighted excerpt",
    }),
    addEventListener(type: string, listener: (event: unknown) => void) {
      const set = winListeners.get(type) ?? new Set();
      set.add(listener);
      winListeners.set(type, set);
    },
    removeEventListener(type: string, listener: (event: unknown) => void) {
      winListeners.get(type)?.delete(listener);
    },
  };

  return {
    body,
    dispatchDoc(type: string, event: Record<string, unknown> = {}) {
      for (const listener of docListeners.get(type) ?? []) {
        listener(event);
      }
    },
    restore() {
      g.document = prevDoc;
      g.window = prevWin;
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("QuotePluginController", () => {
  it("resolves main split pane vs Explorer agent accurately from DOM layout coordinates", () => {
    const { client } = createFakeClient(
      {
        ws_1: {
          panes: [
            { id: "pane_left", kind: "main", tabIds: ["tab_a"], activeTabId: "tab_a" },
            { id: "pane_right", kind: "main", tabIds: ["tab_b"], activeTabId: "tab_b" },
            { id: "pane_exp", kind: "explorer", tabIds: ["tab_side"], activeTabId: "tab_side" },
          ],
          tabs: [
            { id: "tab_a", paneId: "pane_left", panelId: "paseo/agent", params: { agentId: "agent_a" }, locations: ["workspace"], title: "A", modified: false },
            { id: "tab_b", paneId: "pane_right", panelId: "paseo/agent", params: { agentId: "agent_b" }, locations: ["workspace"], title: "B", modified: false },
            { id: "tab_side", paneId: "pane_exp", panelId: "paseo/agent", params: { agentId: "agent_side" }, locations: ["explorer"], title: "Side", modified: false },
          ],
          focusedPaneId: "pane_left",
          focusedTabId: "tab_a",
          explorer: { visible: true },
        },
      },
      {},
    );

    const controller = new QuotePluginController(client as never, {
      HeaderIcon: (() => null) as never,
      HeaderPopover: (() => null) as never,
    });

    // Selection inside Explorer resolves to Explorer active agent even while pane_left is focused.
    expect(
      controller.resolveAgentForSelection({
        workspaceId: "ws_1",
        inExplorer: true,
        mainChatIndex: -1,
        mainChatCount: 0,
      }),
    ).toEqual({ workspaceId: "ws_1", agentId: "agent_side" });

    // Selection in second main pane resolves to agent_b by reading order even before focus updates.
    expect(
      controller.resolveAgentForSelection({
        workspaceId: "ws_1",
        inExplorer: false,
        mainChatIndex: 1,
        mainChatCount: 2,
      }),
    ).toEqual({ workspaceId: "ws_1", agentId: "agent_b" });

    // Fallback when pane counts do not match uses focusedTabId.
    expect(
      controller.resolveAgentForSelection({
        workspaceId: "ws_1",
        inExplorer: false,
        mainChatIndex: -1,
        mainChatCount: 0,
      }),
    ).toEqual({ workspaceId: "ws_1", agentId: "agent_a" });
  });

  it("quotes selected text into target composer and moves cursor to end", async () => {
    const { client, composersState } = createFakeClient({}, { agent_a: { prompt: "Question:" } });
    const controller = new QuotePluginController(client as never, {
      HeaderIcon: (() => null) as never,
      HeaderPopover: (() => null) as never,
    });

    const ok = await controller.quoteIntoAgentComposer({
      agentId: "agent_a",
      text: "line 1\nline 2",
    });
    expect(ok).toBe(true);

    const comp = composersState.get("agent_a")!;
    expect(comp.prompt).toBe("Question:\n\n> line 1\n> line 2\n\n");
    expect(comp.focus).toHaveBeenCalledWith({
      selection: { start: comp.prompt.length, end: comp.prompt.length },
    });
  });

  it("only treats visible side chats as open when activeOnly is set and ignores hidden Explorer tabs", async () => {
    const layouts: Record<string, unknown> = {
      ws_1: {
        panes: [{ id: "pane_main", kind: "main", tabIds: ["tab_parent"], activeTabId: "tab_parent" }],
        tabs: [
          { id: "tab_parent", paneId: "pane_main", panelId: "paseo/agent", params: { agentId: "agent_parent" }, locations: ["workspace"], title: "Parent", modified: false },
          { id: "tab_side_hidden_exp", paneId: "pane_exp", panelId: "paseo/agent", params: { agentId: "agent_side" }, locations: ["explorer"], title: "Side", modified: false },
        ],
        focusedPaneId: "pane_main",
        focusedTabId: "tab_parent",
        explorer: { visible: false },
      },
    };
    const agentEntries = [
      { agent: { id: "agent_parent", workspaceId: "ws_1", title: "Parent", provider: "codex", status: "idle" } },
      {
        agent: {
          id: "agent_side",
          workspaceId: "ws_1",
          title: "Side",
          provider: "codex",
          status: "idle",
          labels: { [SIDE_CHAT_LABEL]: "true", [SIDE_CHAT_PARENT_LABEL]: "agent_parent" },
        },
      },
    ];
    const { client } = createFakeClient(layouts, {}, agentEntries);
    const controller = new QuotePluginController(client as never, {
      HeaderIcon: (() => null) as never,
      HeaderPopover: (() => null) as never,
    });
    controller.start();
    await Promise.resolve();
    await Promise.resolve();

    // Hidden Explorer tab is not treated as open.
    expect(controller.findOpenSideChatForParent("ws_1", "agent_parent")).toBeNull();
    expect(controller.findOpenSideChatForParent("ws_1", "agent_parent", { activeOnly: true })).toBeNull();

    // Inactive background tab in a visible pane matches default lookup, not activeOnly.
    layouts.ws_1 = {
      panes: [{ id: "pane_main", kind: "main", tabIds: ["tab_parent", "tab_side"], activeTabId: "tab_parent" }],
      tabs: [
        { id: "tab_parent", paneId: "pane_main", panelId: "paseo/agent", params: { agentId: "agent_parent" }, locations: ["workspace"], title: "Parent", modified: false },
        { id: "tab_side", paneId: "pane_main", panelId: "paseo/agent", params: { agentId: "agent_side" }, locations: ["workspace"], title: "Side", modified: false },
      ],
      focusedPaneId: "pane_main",
      focusedTabId: "tab_parent",
      explorer: { visible: false },
    };
    expect(controller.findOpenSideChatForParent("ws_1", "agent_parent", { activeOnly: true })).toBeNull();
    expect(controller.findOpenSideChatForParent("ws_1", "agent_parent")).toEqual({
      agentId: "agent_side",
      title: "Side",
      tabId: "tab_side",
    });

    // Active tab in a visible split pane matches activeOnly.
    layouts.ws_1 = {
      panes: [
        { id: "pane_main", kind: "main", tabIds: ["tab_parent"], activeTabId: "tab_parent" },
        { id: "pane_side", kind: "main", tabIds: ["tab_side"], activeTabId: "tab_side" },
      ],
      tabs: [
        { id: "tab_parent", paneId: "pane_main", panelId: "paseo/agent", params: { agentId: "agent_parent" }, locations: ["workspace"], title: "Parent", modified: false },
        { id: "tab_side", paneId: "pane_side", panelId: "paseo/agent", params: { agentId: "agent_side" }, locations: ["workspace"], title: "Side", modified: false },
      ],
      focusedPaneId: "pane_main",
      focusedTabId: "tab_parent",
      explorer: { visible: false },
    };
    expect(controller.findOpenSideChatForParent("ws_1", "agent_parent", { activeOnly: true })).toEqual({
      agentId: "agent_side",
      title: "Side",
      tabId: "tab_side",
    });

    controller.dispose();
  });

  it("hides + Side and To parent buttons when not applicable and preserves visibility across theme updates", async () => {
    const dom = installFakeDom();
    try {
      const layouts: Record<string, unknown> = {
        ws_1: {
          panes: [{ id: "pane_main", kind: "main", tabIds: ["tab_parent"], activeTabId: "tab_parent" }],
          tabs: [
            { id: "tab_parent", paneId: "pane_main", panelId: "paseo/agent", params: { agentId: "agent_parent" }, locations: ["workspace"], title: "Parent", modified: false },
          ],
          focusedPaneId: "pane_main",
          focusedTabId: "tab_parent",
          explorer: { visible: false },
        },
      };
      const agentEntries = [
        { agent: { id: "agent_parent", workspaceId: "ws_1", title: "Parent", provider: "codex", status: "idle" } },
        {
          agent: {
            id: "agent_side",
            workspaceId: "ws_1",
            title: "Side",
            provider: "codex",
            status: "idle",
            labels: { [SIDE_CHAT_LABEL]: "true", [SIDE_CHAT_PARENT_LABEL]: "agent_parent" },
          },
        },
      ];
      const { client } = createFakeClient(layouts, {}, agentEntries);
      const controller = new QuotePluginController(client as never, {
        HeaderIcon: (() => null) as never,
        HeaderPopover: (() => null) as never,
      });
      controller.start();
      await Promise.resolve();
      await Promise.resolve();

      vi.useFakeTimers();
      const uninstall = installSelectionToolbar(controller);
      const toolbar = dom.body.childNodes.find((n) => "data-paseo-quote-toolbar" in n.attrs);
      expect(toolbar).toBeDefined();
      const [quoteBtn, divider1, sideChatBtn, divider2, appendSideBtn, divider3, toParentBtn] =
        toolbar!.childNodes;

      // 1) Parent chat with no open side chat: only Quote and Side chat are shown.
      dom.dispatchDoc("mouseup");
      vi.advanceTimersByTime(30);
      expect(quoteBtn.style.display).toBe("inline-flex");
      expect(divider1.style.display).toBe("block");
      expect(sideChatBtn.style.display).toBe("inline-flex");
      expect(divider2.style.display).toBe("none");
      expect(appendSideBtn.style.display).toBe("none");
      expect(divider3.style.display).toBe("none");
      expect(toParentBtn.style.display).toBe("none");

      // Theme update while visible must not re-show hidden buttons.
      controller.updateTheme({
        colors: {
          ...controller.getTheme().colors,
          surface1: "#ffffff",
          foreground: "#111111",
        },
      });
      expect(appendSideBtn.style.display).toBe("none");
      expect(toParentBtn.style.display).toBe("none");

      // 2) Parent chat with a visibly open side chat: + Side appears, To parent stays hidden.
      layouts.ws_1 = {
        panes: [
          { id: "pane_main", kind: "main", tabIds: ["tab_parent"], activeTabId: "tab_parent" },
          { id: "pane_side", kind: "main", tabIds: ["tab_side"], activeTabId: "tab_side" },
        ],
        tabs: [
          { id: "tab_parent", paneId: "pane_main", panelId: "paseo/agent", params: { agentId: "agent_parent" }, locations: ["workspace"], title: "Parent", modified: false },
          { id: "tab_side", paneId: "pane_side", panelId: "paseo/agent", params: { agentId: "agent_side" }, locations: ["workspace"], title: "Side", modified: false },
        ],
        focusedPaneId: "pane_main",
        focusedTabId: "tab_parent",
        explorer: { visible: false },
      };
      dom.dispatchDoc("mouseup");
      vi.advanceTimersByTime(30);
      expect(divider2.style.display).toBe("block");
      expect(appendSideBtn.style.display).toBe("inline-flex");
      expect(divider3.style.display).toBe("none");
      expect(toParentBtn.style.display).toBe("none");

      // 3) Side chat focused: To parent appears, + Side hides.
      layouts.ws_1 = {
        panes: [{ id: "pane_side", kind: "main", tabIds: ["tab_side"], activeTabId: "tab_side" }],
        tabs: [
          { id: "tab_side", paneId: "pane_side", panelId: "paseo/agent", params: { agentId: "agent_side" }, locations: ["workspace"], title: "Side", modified: false },
        ],
        focusedPaneId: "pane_side",
        focusedTabId: "tab_side",
        explorer: { visible: false },
      };
      dom.dispatchDoc("mouseup");
      vi.advanceTimersByTime(30);
      expect(divider2.style.display).toBe("none");
      expect(appendSideBtn.style.display).toBe("none");
      expect(divider3.style.display).toBe("block");
      expect(toParentBtn.style.display).toBe("inline-flex");

      uninstall();
      controller.dispose();
    } finally {
      dom.restore();
    }
  });
});
