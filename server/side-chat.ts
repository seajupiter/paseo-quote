import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { PluginHandlerContext, PluginSettings } from "@getpaseo/plugin/server";
import {
  DEFAULT_QUOTE_SETTINGS,
  SIDE_CHAT_LABEL,
  SIDE_CHAT_META_PARENT,
  SIDE_CHAT_META_QUOTED,
  SIDE_CHAT_PARENT_LABEL,
  SIDE_CHAT_TIMELINE_KIND,
  createSideChatRpc,
  quoteSettingsSchema,
  type ContextDepth,
  type QuoteSettingsValues,
} from "../shared/contracts";
import {
  buildSideChatSystemPrompt,
  buildSideChatTitle,
  formatQuoteText,
  normalizeSelectedText,
  selectParentContext,
  type ContextTurn,
} from "../shared/quote-format";

const MAX_TIMELINE_PAGES_FULL = 4;
const MAX_TIMELINE_CARD_QUOTE_CHARS = 24000;

async function readSettings(
  settings: PluginSettings<typeof quoteSettingsSchema>,
): Promise<QuoteSettingsValues> {
  try {
    const state = await settings.read();
    if (state.status === "ready") return state.values;
  } catch (error) {
    console.warn("[paseo-quote] Failed to read settings; using defaults", error);
  }
  return DEFAULT_QUOTE_SETTINGS;
}

async function resolveProviderModel(input: {
  paseo: PluginHandlerContext["paseo"];
  parentProvider: string;
  parentModel: string | null;
  parentCwd: string;
  modelOverride: string;
}): Promise<{ providerSelection: string; sameProvider: boolean }> {
  const override = input.modelOverride.trim();
  if (override.length > 0) {
    const slash = override.indexOf("/");
    if (slash <= 0 || slash === override.length - 1) {
      throw new Error(
        `Invalid side chat model override "${override}". Expected "provider/model" (for example "claude/claude-sonnet-4-5").`,
      );
    }
    const overrideProvider = override.slice(0, slash);
    return {
      providerSelection: override,
      sameProvider: overrideProvider === input.parentProvider,
    };
  }

  const model = input.parentModel?.trim() ?? "";
  if (model.length > 0) {
    const prefix = `${input.parentProvider}/`;
    return {
      providerSelection: model.startsWith(prefix) ? model : `${prefix}${model}`,
      sameProvider: true,
    };
  }

  // Fallback when the parent agent does not report an explicit model ID.
  const listed = await input.paseo.providers.listModels(input.parentProvider, {
    cwd: input.parentCwd,
  });
  const candidates = (listed.models ?? []).filter((m) => m.isSelectable !== false);
  const picked = candidates.find((m) => m.isDefault) ?? candidates[0];
  if (!picked) {
    throw new Error(
      `Parent agent (${input.parentProvider}) has no active model and no default model was discovered. Configure a Model override in Settings > Plugins > Quote & Side Chat.`,
    );
  }
  const prefix = `${input.parentProvider}/`;
  return {
    providerSelection: picked.id.startsWith(prefix) ? picked.id : `${prefix}${picked.id}`,
    sameProvider: true,
  };
}

async function fetchParentTurns(
  paseo: PluginHandlerContext["paseo"],
  parentAgentId: string,
  depth: ContextDepth,
): Promise<ContextTurn[]> {
  if (depth === "none") return [];

  const timeline = paseo.agents.ref(parentAgentId).timeline;
  const pageLimit = depth === "last-turn" ? 20 : depth === "recent" ? 60 : 80;
  const firstPage = await timeline.refetch({
    direction: "tail",
    limit: pageLimit,
    projection: "projected",
    wholeTurns: true,
  });

  const pages = [firstPage];
  if (depth === "full") {
    let current = firstPage;
    for (let i = 1; i < MAX_TIMELINE_PAGES_FULL; i += 1) {
      if (!current.hasOlder || !current.startCursor) break;
      const older = await timeline.refetch({
        direction: "before",
        cursor: current.startCursor,
        limit: pageLimit,
        projection: "projected",
        wholeTurns: true,
      });
      if (older.entries.length === 0) break;
      pages.unshift(older);
      current = older;
    }
  }

  const turns: ContextTurn[] = [];
  for (const page of pages) {
    for (const entry of page.entries) {
      const item = entry.item;
      if (item.type === "user_message") {
        turns.push({
          role: "user",
          text: item.text,
          messageId: item.messageId,
        });
      } else if (item.type === "assistant_message") {
        turns.push({
          role: "assistant",
          text: item.text,
          messageId: item.messageId,
        });
      }
    }
  }

  return turns;
}

export async function createSideChatHandler(
  input: RpcInput<typeof createSideChatRpc>,
  context: PluginHandlerContext,
  settingsStore: PluginSettings<typeof quoteSettingsSchema>,
): Promise<RpcOutput<typeof createSideChatRpc>> {
  const { paseo } = context;
  const settings = await readSettings(settingsStore);

  const parentRef = paseo.agents.ref(input.parentAgentId);
  const refreshed = await parentRef.refresh();
  if (!refreshed?.agent) {
    throw new Error("Parent agent is unavailable or archived.");
  }
  const parent = refreshed.agent;
  const parentTitle = parent.title?.trim() || `${parent.provider} chat`;

  const { providerSelection, sameProvider } = await resolveProviderModel({
    paseo,
    parentProvider: parent.provider,
    parentModel: parent.model ?? null,
    parentCwd: parent.cwd,
    modelOverride: settings.modelOverride,
  });

  const cleanQuote = input.quotedText ? normalizeSelectedText(input.quotedText) : "";
  const cleanInitialPrompt = input.initialPrompt ? normalizeSelectedText(input.initialPrompt) : "";

  let turns: ContextTurn[] = [];
  try {
    turns = await fetchParentTurns(paseo, input.parentAgentId, settings.contextDepth);
  } catch (error) {
    console.warn("[paseo-quote] Failed to read parent timeline; continuing with quote only", error);
  }

  const maxChars = Number.parseInt(settings.maxContextChars, 10) || 16000;
  const builtContext = selectParentContext({
    turns,
    depth: settings.contextDepth,
    maxChars,
    quotedText: cleanQuote || undefined,
    messageId: input.messageId,
  });

  const systemPrompt = buildSideChatSystemPrompt({
    instructions: settings.sideChatInstructions,
    parentTitle,
    parentAgentId: parent.id,
    quotedText: cleanQuote || undefined,
    context: builtContext,
  });

  const title = buildSideChatTitle(
    cleanQuote || undefined,
    cleanInitialPrompt || undefined,
    parentTitle,
  );

  // If the caller supplied an initial question (e.g. from /aside), pair it with the quote.
  let promptToSend: string | undefined;
  if (cleanInitialPrompt) {
    if (cleanQuote) {
      const formattedQuote = formatQuoteText(cleanQuote, settings.quoteStyle);
      promptToSend = `${formattedQuote}\n\n${cleanInitialPrompt}`;
    } else {
      promptToSend = cleanInitialPrompt;
    }
  }

  const metadata: Record<string, string> = {
    [SIDE_CHAT_META_PARENT]: parent.id,
  };
  if (cleanQuote) {
    metadata[SIDE_CHAT_META_QUOTED] = cleanQuote.slice(0, 8000);
  }

  const created = await paseo.workspaces.ref(input.workspaceId).agents.create({
    config: {
      provider: providerSelection,
      systemPrompt,
      ...(sameProvider && parent.currentModeId ? { modeId: parent.currentModeId } : {}),
      ...(sameProvider && parent.thinkingOptionId
        ? { thinkingOptionId: parent.thinkingOptionId }
        : {}),
    },
    parent: parent.id,
    title,
    ...(promptToSend ? { prompt: promptToSend } : {}),
    labels: {
      [SIDE_CHAT_LABEL]: "true",
      [SIDE_CHAT_PARENT_LABEL]: parent.id,
    },
    metadata,
  });

  let timelineCardAppended = false;
  if (cleanQuote || builtContext.seededTurns > 0) {
    try {
      await paseo.agents.ref(created.id).timeline.append({
        type: "plugin",
        id: "side-chat-origin",
        kind: SIDE_CHAT_TIMELINE_KIND,
        version: 1,
        data: {
          parentAgentId: parent.id,
          parentTitle,
          workspaceId: input.workspaceId,
          quotedText: cleanQuote.slice(0, MAX_TIMELINE_CARD_QUOTE_CHARS),
          seededTurns: builtContext.seededTurns,
          seededChars: builtContext.seededChars,
          createdAt: new Date().toISOString(),
        },
      });
      timelineCardAppended = true;
    } catch (error) {
      console.warn("[paseo-quote] Could not append side-chat context card", error);
    }
  }

  return {
    agentId: created.id,
    title,
    parentAgentId: parent.id,
    parentTitle,
    seededTurns: builtContext.seededTurns,
    seededChars: builtContext.seededChars,
    timelineCardAppended,
  };
}
