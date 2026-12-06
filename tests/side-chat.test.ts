import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_QUOTE_SETTINGS,
  SIDE_CHAT_LABEL,
  SIDE_CHAT_META_PARENT,
  SIDE_CHAT_META_QUOTED,
  SIDE_CHAT_PARENT_LABEL,
  SIDE_CHAT_TIMELINE_KIND,
} from "../shared/contracts";
import { createSideChatHandler } from "../server/side-chat";

function createFakeSettings(overrides: Partial<typeof DEFAULT_QUOTE_SETTINGS> = {}) {
  const values = { ...DEFAULT_QUOTE_SETTINGS, ...overrides };
  return {
    read: vi.fn(async () => ({
      status: "ready" as const,
      revision: "rev-1",
      values,
    })),
    subscribe: vi.fn(() => () => {}),
  };
}

describe("createSideChatHandler", () => {
  it("seeds parent context, creates a child agent, and appends a side-chat origin card", async () => {
    const appendMock = vi.fn(async () => ({ seq: 1, epoch: "ep-1" }));
    const createAgentMock = vi.fn(async () => ({ id: "agent_side_1" }));
    const refetchMock = vi.fn(async () => ({
      entries: [
        { item: { type: "user_message", text: "Explain the cache", messageId: "u1" } },
        {
          item: {
            type: "assistant_message",
            text: "The cache evicts LRU entries after 5 minutes.",
            messageId: "a1",
          },
        },
      ],
      hasOlder: false,
      startCursor: null,
    }));

    const fakePaseo = {
      agents: {
        ref: vi.fn((id: string) => {
          if (id === "agent_parent") {
            return {
              refresh: vi.fn(async () => ({
                agent: {
                  id: "agent_parent",
                  provider: "claude",
                  model: "claude-sonnet-4-5",
                  cwd: "/repo",
                  title: "Cache investigation",
                  currentModeId: "default",
                  thinkingOptionId: "medium",
                },
              })),
              timeline: { refetch: refetchMock },
            };
          }
          return {
            timeline: { append: appendMock },
          };
        }),
      },
      workspaces: {
        ref: vi.fn(() => ({
          agents: { create: createAgentMock },
        })),
      },
      providers: {
        listModels: vi.fn(),
      },
    };

    const result = await createSideChatHandler(
      {
        workspaceId: "ws_1",
        parentAgentId: "agent_parent",
        quotedText: "evicts LRU entries after 5 minutes",
        messageId: "a1",
      },
      { paseo: fakePaseo as never },
      createFakeSettings() as never,
    );

    expect(result).toMatchObject({
      agentId: "agent_side_1",
      parentAgentId: "agent_parent",
      parentTitle: "Cache investigation",
      seededTurns: 2,
      timelineCardAppended: true,
    });

    expect(createAgentMock).toHaveBeenCalledTimes(1);
    const createArg = (createAgentMock.mock.calls[0] as unknown[])[0] as Record<string, unknown>;
    expect(createArg.parent).toBe("agent_parent");
    expect(createArg.prompt).toBeUndefined();
    expect(createArg.labels).toEqual({
      [SIDE_CHAT_LABEL]: "true",
      [SIDE_CHAT_PARENT_LABEL]: "agent_parent",
    });
    expect(createArg.metadata).toEqual({
      [SIDE_CHAT_META_PARENT]: "agent_parent",
      [SIDE_CHAT_META_QUOTED]: "evicts LRU entries after 5 minutes",
    });
    const config = createArg.config as Record<string, unknown>;
    expect(config.provider).toBe("claude/claude-sonnet-4-5");
    expect(config.modeId).toBe("default");
    expect(config.thinkingOptionId).toBe("medium");
    expect(String(config.systemPrompt)).toContain("<quoted_excerpt>\nevicts LRU entries after 5 minutes\n</quoted_excerpt>");
    expect(String(config.systemPrompt)).toContain("The cache evicts LRU entries after 5 minutes.");

    expect(appendMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "plugin",
        id: "side-chat-origin",
        kind: SIDE_CHAT_TIMELINE_KIND,
        version: 1,
      }),
    );
  });

  it("uses modelOverride across providers and drops parent mode/thinking when switching providers", async () => {
    const createAgentMock = vi.fn(async () => ({ id: "agent_side_2" }));
    const fakePaseo = {
      agents: {
        ref: vi.fn((id: string) =>
          id === "agent_parent"
            ? {
                refresh: vi.fn(async () => ({
                  agent: {
                    id: "agent_parent",
                    provider: "claude",
                    model: "claude-opus-4-6",
                    cwd: "/repo",
                    title: "Main",
                    currentModeId: "claude-mode",
                    thinkingOptionId: "high",
                  },
                })),
                timeline: { refetch: vi.fn(async () => ({ entries: [], hasOlder: false, startCursor: null })) },
              }
            : { timeline: { append: vi.fn(async () => ({ seq: 1, epoch: "e" })) } },
        ),
      },
      workspaces: {
        ref: vi.fn(() => ({ agents: { create: createAgentMock } })),
      },
      providers: { listModels: vi.fn() },
    };

    await createSideChatHandler(
      {
        workspaceId: "ws_1",
        parentAgentId: "agent_parent",
        initialPrompt: "Quick check",
      },
      { paseo: fakePaseo as never },
      createFakeSettings({ modelOverride: "codex/gpt-5.4", contextDepth: "none" }) as never,
    );

    const createArg = (createAgentMock.mock.calls[0] as unknown[])[0] as Record<string, unknown>;
    const config = createArg.config as Record<string, unknown>;
    expect(config.provider).toBe("codex/gpt-5.4");
    expect(config.modeId).toBeUndefined();
    expect(config.thinkingOptionId).toBeUndefined();
    expect(createArg.prompt).toBe("Quick check");
  });

  it("discovers provider default model when parent agent has model = null", async () => {
    const createAgentMock = vi.fn(async () => ({ id: "agent_side_3" }));
    const listModelsMock = vi.fn(async () => ({
      models: [
        { id: "model-a", isDefault: false, isSelectable: true },
        { id: "model-default", isDefault: true, isSelectable: true },
      ],
    }));

    const fakePaseo = {
      agents: {
        ref: vi.fn((id: string) =>
          id === "agent_parent"
            ? {
                refresh: vi.fn(async () => ({
                  agent: {
                    id: "agent_parent",
                    provider: "antigravity",
                    model: null,
                    cwd: "/repo",
                    title: "Main",
                  },
                })),
                timeline: { refetch: vi.fn(async () => ({ entries: [], hasOlder: false, startCursor: null })) },
              }
            : { timeline: { append: vi.fn(async () => ({ seq: 1, epoch: "e" })) } },
        ),
      },
      workspaces: {
        ref: vi.fn(() => ({ agents: { create: createAgentMock } })),
      },
      providers: { listModels: listModelsMock },
    };

    await createSideChatHandler(
      {
        workspaceId: "ws_1",
        parentAgentId: "agent_parent",
        quotedText: "hello world",
      },
      { paseo: fakePaseo as never },
      createFakeSettings({ contextDepth: "none" }) as never,
    );

    expect(listModelsMock).toHaveBeenCalledWith("antigravity", { cwd: "/repo" });
    const createArg = (createAgentMock.mock.calls[0] as unknown[])[0] as Record<string, unknown>;
    expect((createArg.config as Record<string, unknown>).provider).toBe(
      "antigravity/model-default",
    );
  });
});
