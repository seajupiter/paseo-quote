import { settingsRpc, type PluginTheme } from "@getpaseo/plugin";
import type {
  PluginButtonMenuEntry,
  PluginButtonRegistration,
  PluginClientContext,
  PluginComposer,
  PluginTabPlacement,
} from "@getpaseo/plugin/client";
import type { ComponentType } from "react";
import type { PluginButtonContentProps, PluginButtonIconProps } from "@getpaseo/plugin/client";
import {
  DEFAULT_QUOTE_SETTINGS,
  SIDE_CHAT_LABEL,
  SIDE_CHAT_META_PARENT,
  SIDE_CHAT_META_QUOTED,
  SIDE_CHAT_PARENT_LABEL,
  createSideChatRpc,
  quoteSettings,
  quoteSettingsSchema,
  type QuoteSettingsValues,
  type SideChatPlacement,
} from "../shared/contracts";
import { buildComposerPromptWithQuote, normalizeSelectedText, truncateText } from "../shared/quote-format";

export interface TrackedAgent {
  id: string;
  workspaceId: string;
  title: string;
  provider: string;
  model: string | null;
  status: string;
  parentAgentId: string | null;
  isSideChat: boolean;
  sideChatParentId: string | null;
  quotedPreview: string | null;
  updatedAt: string;
}

export interface OpenSideChatInfo {
  agentId: string;
  title: string;
  tabId: string;
}

interface OwnedDirectorySub {
  release(): Promise<void>;
}

const DEFAULT_FALLBACK_THEME: PluginTheme = {
  colors: {
    surface0: "#141417",
    surface1: "#1d1e22",
    surface2: "#282a30",
    foreground: "#f4f4f6",
    foregroundMuted: "#a0a3ad",
    border: "#32353d",
    accent: "#4c8bf5",
    accentForeground: "#ffffff",
    statusSuccess: "#2ea043",
    statusWarning: "#d29922",
    statusDanger: "#f85149",
  },
};

function asTrackedAgent(raw: {
  id: string;
  workspaceId?: string | null;
  title?: string | null;
  provider: string;
  model?: string | null;
  status: string;
  parentAgentId?: string | null;
  archivedAt?: string | null;
  background?: boolean;
  labels?: Record<string, string>;
  metadata?: Record<string, unknown>;
  updatedAt?: string;
}): TrackedAgent | null {
  if (raw.archivedAt || raw.background || !raw.workspaceId) return null;
  const labels = raw.labels ?? {};
  const metadata = raw.metadata ?? {};
  const metaParent =
    typeof metadata[SIDE_CHAT_META_PARENT] === "string"
      ? (metadata[SIDE_CHAT_META_PARENT] as string)
      : null;
  const labelParent =
    typeof labels[SIDE_CHAT_PARENT_LABEL] === "string" ? labels[SIDE_CHAT_PARENT_LABEL] : null;
  const isSideChat = labels[SIDE_CHAT_LABEL] === "true" || metaParent !== null;
  const sideChatParentId = isSideChat
    ? labelParent ?? metaParent ?? raw.parentAgentId ?? null
    : null;
  const quotedRaw =
    typeof metadata[SIDE_CHAT_META_QUOTED] === "string"
      ? (metadata[SIDE_CHAT_META_QUOTED] as string)
      : null;

  return {
    id: raw.id,
    workspaceId: raw.workspaceId,
    title: raw.title?.trim() || `${raw.provider} chat`,
    provider: raw.provider,
    model: raw.model ?? null,
    status: raw.status,
    parentAgentId: raw.parentAgentId ?? null,
    isSideChat,
    sideChatParentId,
    quotedPreview: quotedRaw ? truncateText(normalizeSelectedText(quotedRaw), 90) : null,
    updatedAt: raw.updatedAt ?? "",
  };
}

function resolvePlacement(
  client: PluginClientContext,
  workspaceId: string,
  parentAgentId: string,
  preference: SideChatPlacement,
): PluginTabPlacement {
  if (preference === "explorer") {
    return { type: "explorer" };
  }
  if (preference === "split-right") {
    try {
      const layout = client.workspaceLayout(workspaceId).get();
      const parentTab = layout.tabs.find(
        (tab) => tab.panelId === "paseo/agent" && String(tab.params.agentId) === parentAgentId,
      );
      const targetPaneId = parentTab?.paneId ?? layout.focusedPaneId;
      if (targetPaneId) {
        const pane = layout.panes.find((p) => p.id === targetPaneId);
        if (pane && pane.kind === "main") {
          return { type: "split", paneId: targetPaneId, side: "right", size: 0.42 };
        }
      }
    } catch {
      // Fall through to beside placement.
    }
    return { type: "beside" };
  }
  return { type: "beside" };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function waitForComposer(
  client: PluginClientContext,
  agentId: string,
  timeoutMs = 4000,
): Promise<PluginComposer | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() <= deadline) {
    const [composer] = client.composers({ agentId });
    if (composer) return composer;
    await delay(80);
  }
  return null;
}

export class QuotePluginController {
  readonly client: PluginClientContext;

  private readonly workspaces = new Set<string>();
  private readonly agents = new Map<string, TrackedAgent>();
  private readonly headerButtons = new Map<string, PluginButtonRegistration>();
  private readonly composerPills = new Map<string, PluginButtonRegistration>();
  private readonly listeners = new Set<() => void>();
  private readonly themeListeners = new Set<(theme: PluginTheme) => void>();
  private readonly settingsListeners = new Set<(settings: QuoteSettingsValues) => void>();

  private readonly headerIcon: ComponentType<PluginButtonIconProps>;
  private readonly headerPopover: ComponentType<PluginButtonContentProps>;
  private readonly lifetime = new AbortController();

  private settings: QuoteSettingsValues = DEFAULT_QUOTE_SETTINGS;
  private theme: PluginTheme = DEFAULT_FALLBACK_THEME;
  private lastActiveWorkspaceId: string | null = null;
  private stopped = false;
  private version = 0;
  private agentDirectorySub: OwnedDirectorySub | null = null;
  private workspaceDirectorySub: OwnedDirectorySub | null = null;

  constructor(
    client: PluginClientContext,
    ui: {
      HeaderIcon: ComponentType<PluginButtonIconProps>;
      HeaderPopover: ComponentType<PluginButtonContentProps>;
    },
  ) {
    this.client = client;
    this.headerIcon = ui.HeaderIcon;
    this.headerPopover = ui.HeaderPopover;
  }

  start(): void {
    void this.loadSettings();
    this.startWorkspaceSubscription();
    this.startAgentSubscription();
  }

  dispose(): void {
    this.stopped = true;
    this.lifetime.abort();
    for (const reg of this.headerButtons.values()) reg.remove();
    this.headerButtons.clear();
    for (const reg of this.composerPills.values()) reg.remove();
    this.composerPills.clear();
    void this.agentDirectorySub?.release();
    void this.workspaceDirectorySub?.release();
    this.agentDirectorySub = null;
    this.workspaceDirectorySub = null;
    this.listeners.clear();
    this.themeListeners.clear();
    this.settingsListeners.clear();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getVersion = (): number => this.version;

  getSettings(): QuoteSettingsValues {
    return this.settings;
  }

  updateCachedSettings(next: QuoteSettingsValues): void {
    this.settings = next;
    for (const listener of this.settingsListeners) listener(next);
    this.emitChange();
  }

  subscribeSettings(listener: (settings: QuoteSettingsValues) => void): () => void {
    this.settingsListeners.add(listener);
    return () => {
      this.settingsListeners.delete(listener);
    };
  }

  getTheme(): PluginTheme {
    return this.theme;
  }

  noteActiveWorkspace(workspaceId: string): void {
    this.lastActiveWorkspaceId = workspaceId;
  }

  getLastActiveWorkspaceId(): string | null {
    return this.lastActiveWorkspaceId;
  }

  updateTheme(next: PluginTheme): void {
    if (
      this.theme.colors.surface0 === next.colors.surface0 &&
      this.theme.colors.surface1 === next.colors.surface1 &&
      this.theme.colors.accent === next.colors.accent &&
      this.theme.colors.foreground === next.colors.foreground
    ) {
      return;
    }
    this.theme = next;
    for (const listener of this.themeListeners) listener(next);
  }

  subscribeTheme(listener: (theme: PluginTheme) => void): () => void {
    this.themeListeners.add(listener);
    return () => {
      this.themeListeners.delete(listener);
    };
  }

  getAgent(agentId: string): TrackedAgent | null {
    return this.agents.get(agentId) ?? null;
  }

  getSideChatsForWorkspace(workspaceId: string): TrackedAgent[] {
    const list: TrackedAgent[] = [];
    for (const agent of this.agents.values()) {
      if (agent.workspaceId === workspaceId && agent.isSideChat) {
        list.push(agent);
      }
    }
    list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return list;
  }

  getSideChatsForParent(parentAgentId: string): TrackedAgent[] {
    const list: TrackedAgent[] = [];
    for (const agent of this.agents.values()) {
      if (agent.isSideChat && agent.sideChatParentId === parentAgentId) {
        list.push(agent);
      }
    }
    list.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return list;
  }

  getParentOfSideChat(agentId: string): TrackedAgent | null {
    const agent = this.agents.get(agentId);
    if (!agent?.isSideChat || !agent.sideChatParentId) return null;
    return this.agents.get(agent.sideChatParentId) ?? null;
  }

  findFocusedAgentInWorkspace(workspaceId: string): TrackedAgent | null {
    try {
      const layout = this.client.workspaceLayout(workspaceId).get();
      const focusedTab = layout.tabs.find((t) => t.id === layout.focusedTabId);
      if (focusedTab?.panelId === "paseo/agent") {
        const id = String(focusedTab.params.agentId ?? "");
        const tracked = this.agents.get(id);
        if (tracked) return tracked;
      }
      for (const pane of layout.panes) {
        if (pane.kind !== "main" || !pane.activeTabId) continue;
        const tab = layout.tabs.find((t) => t.id === pane.activeTabId);
        if (tab?.panelId === "paseo/agent") {
          const id = String(tab.params.agentId ?? "");
          const tracked = this.agents.get(id);
          if (tracked) return tracked;
        }
      }
    } catch {
      // Layout unavailable for workspace.
    }
    return null;
  }

  /**
   * Resolves the exact agent for a DOM selection on web/desktop using the workspace layout.
   */
  resolveAgentForSelection(input: {
    workspaceId: string | null;
    inExplorer: boolean;
    mainChatIndex: number;
    mainChatCount: number;
  }): { workspaceId: string; agentId: string } | null {
    const candidateWorkspaces = input.workspaceId
      ? [input.workspaceId]
      : Array.from(this.workspaces);

    for (const workspaceId of candidateWorkspaces) {
      let layout;
      try {
        layout = this.client.workspaceLayout(workspaceId).get();
      } catch {
        continue;
      }
      if (layout.panes.length === 0 && layout.tabs.length === 0) continue;

      if (input.inExplorer) {
        const explorerPane = layout.panes.find((p) => p.kind === "explorer");
        if (explorerPane?.activeTabId) {
          const tab = layout.tabs.find((t) => t.id === explorerPane.activeTabId);
          if (tab?.panelId === "paseo/agent" && tab.params.agentId) {
            return { workspaceId, agentId: String(tab.params.agentId) };
          }
        }
      }

      const mainAgentTabs = layout.panes
        .filter((p) => p.kind === "main" && p.activeTabId !== null)
        .map((p) => layout.tabs.find((t) => t.id === p.activeTabId))
        .filter((t): t is NonNullable<typeof t> => t !== undefined && t.panelId === "paseo/agent");

      if (
        input.mainChatIndex >= 0 &&
        input.mainChatCount === mainAgentTabs.length &&
        mainAgentTabs[input.mainChatIndex]?.params.agentId
      ) {
        return {
          workspaceId,
          agentId: String(mainAgentTabs[input.mainChatIndex].params.agentId),
        };
      }

      if (layout.focusedTabId) {
        const focused = layout.tabs.find((t) => t.id === layout.focusedTabId);
        if (focused?.panelId === "paseo/agent" && focused.params.agentId) {
          return { workspaceId, agentId: String(focused.params.agentId) };
        }
      }

      if (mainAgentTabs.length === 1 && mainAgentTabs[0].params.agentId) {
        return { workspaceId, agentId: String(mainAgentTabs[0].params.agentId) };
      }
    }

    return null;
  }

  /**
   * Finds an already-open side chat tab in the workspace for the given parent agent.
   * When `activeOnly` is true, only matches a side chat currently shown in a visible pane.
   */
  findOpenSideChatForParent(
    workspaceId: string,
    parentAgentId: string,
    options?: { activeOnly?: boolean },
  ): OpenSideChatInfo | null {
    const sideChats = this.getSideChatsForParent(parentAgentId);
    if (sideChats.length === 0) return null;
    const byId = new Map(sideChats.map((s) => [s.id, s]));

    try {
      const layout = this.client.workspaceLayout(workspaceId).get();
      const visiblePanes = layout.panes.filter(
        (p) => p.kind !== "explorer" || layout.explorer.visible,
      );
      const visiblePaneIds = new Set(visiblePanes.map((p) => p.id));
      // Prefer a currently active tab in a visible pane (e.g., side split or visible Explorer).
      const activeTabIds = new Set(
        visiblePanes.map((p) => p.activeTabId).filter((id): id is string => id !== null),
      );
      let fallback: OpenSideChatInfo | null = null;
      for (const tab of layout.tabs) {
        if (tab.panelId !== "paseo/agent") continue;
        const agentId = String(tab.params.agentId ?? "");
        const side = byId.get(agentId);
        if (!side) continue;
        const info: OpenSideChatInfo = { agentId: side.id, title: side.title, tabId: tab.id };
        if (activeTabIds.has(tab.id)) return info;
        if (
          !options?.activeOnly &&
          !fallback &&
          tab.paneId !== null &&
          visiblePaneIds.has(tab.paneId)
        ) {
          fallback = info;
        }
      }
      return fallback;
    } catch {
      return null;
    }
  }

  async quoteIntoAgentComposer(input: { agentId?: string; text: string }): Promise<boolean> {
    const clean = normalizeSelectedText(input.text);
    if (!clean) return false;

    let composer: PluginComposer | undefined = (
      input.agentId
        ? this.client.composers({ agentId: input.agentId })
        : this.client.composers({ focused: true })
    )[0];

    if (!composer && input.agentId) {
      composer = (await waitForComposer(this.client, input.agentId, 1500)) ?? undefined;
    }
    if (!composer) {
      composer = this.client.composers({ focused: true })[0];
    }
    if (!composer) return false;

    const next = buildComposerPromptWithQuote(composer.prompt, clean, this.settings.quoteStyle);
    if (!next) return false;

    composer.setPrompt(next.prompt);
    try {
      await composer.focus({
        selection: { start: next.cursorOffset, end: next.cursorOffset },
      });
    } catch {
      // Focus may reject if input is obscured or transitioning; text is still saved in draft.
    }
    return true;
  }

  openAgentTab(
    workspaceId: string,
    agentId: string,
    placement?: PluginTabPlacement,
  ): void {
    const layout = this.client.workspaceLayout(workspaceId);
    const target = { panelId: "paseo/agent", params: { agentId } } as const;
    try {
      layout.open(target, placement ? { placement } : undefined);
    } catch {
      try {
        layout.open(target, { placement: { type: "beside" } });
      } catch {
        layout.open(target);
      }
    }
  }

  async createAndOpenSideChat(input: {
    workspaceId: string;
    parentAgentId: string;
    quotedText?: string;
    initialPrompt?: string;
    messageId?: string;
  }): Promise<{ agentId: string; title: string; seededTurns: number }> {
    const cleanQuote = input.quotedText ? normalizeSelectedText(input.quotedText) : "";
    const cleanInitial = input.initialPrompt ? normalizeSelectedText(input.initialPrompt) : "";

    const result = await this.client.rpc(createSideChatRpc, {
      workspaceId: input.workspaceId,
      parentAgentId: input.parentAgentId,
      ...(cleanQuote ? { quotedText: cleanQuote } : {}),
      ...(cleanInitial ? { initialPrompt: cleanInitial } : {}),
      ...(input.messageId ? { messageId: input.messageId } : {}),
    });

    const placement = resolvePlacement(
      this.client,
      input.workspaceId,
      input.parentAgentId,
      this.settings.sideChatPlacement,
    );
    this.openAgentTab(input.workspaceId, result.agentId, placement);

    // If no initial prompt was sent, prepare and focus the new side chat's composer.
    if (!cleanInitial) {
      const composer = await waitForComposer(this.client, result.agentId, 4000);
      if (composer) {
        if (cleanQuote && this.settings.prefillSideChatQuote) {
          const next = buildComposerPromptWithQuote(
            composer.prompt,
            cleanQuote,
            this.settings.quoteStyle,
          );
          if (next) {
            composer.setPrompt(next.prompt);
            try {
              await composer.focus({
                selection: { start: next.cursorOffset, end: next.cursorOffset },
              });
            } catch {
              // Draft is preserved even if focus rejects.
            }
          }
        } else {
          try {
            await composer.focus();
          } catch {
            // Ignore focus error on transition.
          }
        }
      }
    }

    return {
      agentId: result.agentId,
      title: result.title,
      seededTurns: result.seededTurns,
    };
  }

  async quoteLastAssistantReplyToParent(input: {
    sideAgentId: string;
    parentAgentId: string;
    workspaceId: string;
  }): Promise<boolean> {
    const page = await this.client.paseo.agents.ref(input.sideAgentId).timeline.refetch({
      direction: "tail",
      limit: 20,
      projection: "projected",
      wholeTurns: true,
    });
    let latestAssistant = "";
    for (let i = page.entries.length - 1; i >= 0; i -= 1) {
      const item = page.entries[i].item;
      if (item.type === "assistant_message" && item.text.trim().length > 0) {
        latestAssistant = item.text;
        break;
      }
    }
    if (!latestAssistant) return false;
    this.openAgentTab(input.workspaceId, input.parentAgentId);
    return this.quoteIntoAgentComposer({ agentId: input.parentAgentId, text: latestAssistant });
  }

  async archiveSideChat(agentId: string): Promise<void> {
    await this.client.paseo.agents.ref(agentId).archive();
  }

  private async loadSettings(): Promise<void> {
    try {
      const rpc = settingsRpc(quoteSettings.id);
      const res = await this.client.rpc(rpc.read, {});
      if (this.stopped) return;
      if (res.status === "ready") {
        const parsed = quoteSettingsSchema.safeParse(res.values);
        if (parsed.success) {
          this.updateCachedSettings(parsed.data);
        }
      }
    } catch (error) {
      if (!this.stopped) {
        console.warn("[paseo-quote] Failed to load initial settings", error);
      }
    }
  }

  private startWorkspaceSubscription(): void {
    void this.client.paseo.workspaces
      .list({ subscribe: {} })
      .then(({ entries, subscription }) => {
        if (this.stopped) {
          void subscription.release();
          return;
        }
        this.workspaceDirectorySub = subscription;
        const applySnapshot = (
          list: readonly { id: string; archivingAt?: string | null; background?: boolean }[],
        ) => {
          this.workspaces.clear();
          for (const ws of list) {
            if (!ws.archivingAt && !ws.background) {
              this.workspaces.add(ws.id);
            }
          }
          this.syncHeaderButtons();
          this.emitChange();
        };
        applySnapshot(entries);
        subscription.subscribe({
          snapshot: (snap) => {
            if (!this.stopped) applySnapshot(snap.entries);
          },
          update: (message) => {
            if (this.stopped || message.type !== "workspace_update") return;
            const update = message.payload;
            if (update.kind === "remove") {
              this.workspaces.delete(update.id);
            } else if (update.workspace) {
              if (update.workspace.archivingAt || update.workspace.background) {
                this.workspaces.delete(update.workspace.id);
              } else {
                this.workspaces.add(update.workspace.id);
              }
            }
            this.syncHeaderButtons();
            this.emitChange();
          },
        });
      })
      .catch((error) => {
        if (!this.stopped) {
          console.warn("[paseo-quote] Workspace observation failed", error);
        }
      });
  }

  private startAgentSubscription(): void {
    void this.client.paseo.agents
      .list({ subscribe: {}, signal: this.lifetime.signal })
      .then(({ entries, subscription }) => {
        if (this.stopped) {
          void subscription.release();
          return;
        }
        this.agentDirectorySub = subscription;
        const applySnapshot = (list: typeof entries) => {
          this.agents.clear();
          for (const entry of list) {
            const tracked = asTrackedAgent(entry.agent);
            if (tracked) this.agents.set(tracked.id, tracked);
          }
          this.syncComposerPills();
          this.emitChange();
        };
        applySnapshot(entries);
        subscription.subscribe({
          snapshot: (snap) => {
            if (!this.stopped) applySnapshot(snap.entries);
          },
          update: (message) => {
            if (this.stopped || message.type !== "agent_update") return;
            const update = message.payload;
            if (update.kind === "remove") {
              this.agents.delete(update.agentId);
            } else {
              const tracked = asTrackedAgent(update.agent);
              if (tracked) this.agents.set(tracked.id, tracked);
              else this.agents.delete(update.agent.id);
            }
            this.syncComposerPills();
            this.emitChange();
          },
        });
      })
      .catch((error) => {
        if (!this.stopped) {
          console.warn("[paseo-quote] Agent observation failed", error);
        }
      });
  }

  private syncHeaderButtons(): void {
    if (this.stopped) return;
    // Remove header buttons for gone workspaces.
    for (const [wsId, reg] of this.headerButtons.entries()) {
      if (!this.workspaces.has(wsId)) {
        reg.remove();
        this.headerButtons.delete(wsId);
      }
    }
    // Add header buttons for active workspaces.
    for (const wsId of this.workspaces) {
      if (this.headerButtons.has(wsId)) continue;
      const reg = this.client.addHeaderButton({
        id: "side-chats",
        workspaceId: wsId,
        button: {
          title: "Side chats",
          icon: this.headerIcon,
          behavior: {
            kind: "popover",
            Content: this.headerPopover,
          },
        },
      });
      this.headerButtons.set(wsId, reg);
    }
  }

  private syncComposerPills(): void {
    if (this.stopped) return;
    const desiredKeys = new Set<string>();

    // Group side chats by parent agent.
    const childrenByParent = new Map<string, TrackedAgent[]>();
    for (const agent of this.agents.values()) {
      if (agent.isSideChat && agent.sideChatParentId) {
        const list = childrenByParent.get(agent.sideChatParentId) ?? [];
        list.push(agent);
        childrenByParent.set(agent.sideChatParentId, list);
      }
    }

    for (const agent of this.agents.values()) {
      const sideChats = childrenByParent.get(agent.id) ?? [];

      // 1) Main agent with >= 1 active side chat gets a "Side chats (N)" pill.
      if (sideChats.length > 0) {
        const key = `parent:${agent.id}`;
        desiredKeys.add(key);
        const sorted = [...sideChats].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        const items: PluginButtonMenuEntry[] = sorted.map((side) => ({
          kind: "item",
          id: `open-${side.id}`,
          title: side.title,
          icon: "MessageSquare",
          behavior: {
            kind: "action",
            onPress: () => {
              const placement = resolvePlacement(
                this.client,
                agent.workspaceId,
                agent.id,
                this.settings.sideChatPlacement,
              );
              this.openAgentTab(agent.workspaceId, side.id, placement);
            },
          },
        }));
        items.push(
          { kind: "separator", id: "sep-new" },
          {
            kind: "item",
            id: "new-side-chat",
            title: "New side chat",
            icon: "Plus",
            behavior: {
              kind: "action",
              onPress: async () => {
                await this.createAndOpenSideChat({
                  workspaceId: agent.workspaceId,
                  parentAgentId: agent.id,
                });
              },
            },
          },
        );
        const label = sideChats.length === 1 ? "Side chat (1)" : `Side chats (${sideChats.length})`;
        const existing = this.composerPills.get(key);
        if (existing) {
          existing.update({
            label,
            title: label,
            behavior: { kind: "menu", items },
          });
        } else {
          this.composerPills.set(
            key,
            this.client.addComposerPill({
              id: "side-chats-list",
              workspaceId: agent.workspaceId,
              agentId: agent.id,
              button: {
                title: label,
                label,
                icon: "MessageSquarePlus",
                behavior: { kind: "menu", items },
              },
            }),
          );
        }
      }

      // 2) Side chat itself gets a "Parent chat" navigation/return pill.
      if (agent.isSideChat && agent.sideChatParentId) {
        const parent = this.agents.get(agent.sideChatParentId);
        if (parent) {
          const key = `side:${agent.id}`;
          desiredKeys.add(key);
          const parentId = parent.id;
          const wsId = agent.workspaceId;
          const sideId = agent.id;
          const items: PluginButtonMenuEntry[] = [
            {
              kind: "item",
              id: "jump-parent",
              title: `Jump to ${truncateText(parent.title, 28)}`,
              icon: "CornerUpLeft",
              behavior: {
                kind: "action",
                onPress: () => {
                  this.openAgentTab(wsId, parentId);
                },
              },
            },
            {
              kind: "item",
              id: "quote-last-to-parent",
              title: "Quote last reply to parent",
              icon: "Quote",
              behavior: {
                kind: "action",
                onPress: async () => {
                  const ok = await this.quoteLastAssistantReplyToParent({
                    sideAgentId: sideId,
                    parentAgentId: parentId,
                    workspaceId: wsId,
                  });
                  if (!ok) {
                    throw new Error("No assistant reply in this side chat to quote yet.");
                  }
                },
              },
            },
            { kind: "separator", id: "sep-archive" },
            {
              kind: "item",
              id: "archive-side",
              title: "Archive side chat",
              icon: "Archive",
              behavior: {
                kind: "action",
                onPress: async () => {
                  await this.archiveSideChat(sideId);
                  this.openAgentTab(wsId, parentId);
                },
              },
            },
          ];

          const existing = this.composerPills.get(key);
          if (existing) {
            existing.update({
              behavior: { kind: "menu", items },
            });
          } else {
            this.composerPills.set(
              key,
              this.client.addComposerPill({
                id: "side-chat-parent",
                workspaceId: wsId,
                agentId: sideId,
                button: {
                  title: "Parent chat",
                  label: "Parent chat",
                  icon: "CornerUpLeft",
                  behavior: { kind: "menu", items },
                },
              }),
            );
          }
        }
      }
    }

    // Clean up pills that no longer apply.
    for (const [key, reg] of this.composerPills.entries()) {
      if (!desiredKeys.has(key)) {
        reg.remove();
        this.composerPills.delete(key);
      }
    }
  }

  private emitChange(): void {
    this.version += 1;
    for (const listener of this.listeners) listener();
  }
}

let activeController: QuotePluginController | null = null;

export function setActiveController(controller: QuotePluginController | null): void {
  activeController = controller;
}

export function getActiveController(): QuotePluginController | null {
  return activeController;
}
