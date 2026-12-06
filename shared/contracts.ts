import { defineRpc, defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const SIDE_CHAT_LABEL = "paseo-quote.side-chat";
export const SIDE_CHAT_PARENT_LABEL = "paseo-quote.parent-agent";
export const SIDE_CHAT_META_PARENT = "paseoQuote.parentAgentId";
export const SIDE_CHAT_META_QUOTED = "paseoQuote.quotedText";
export const SIDE_CHAT_TIMELINE_KIND = "side-chat-context";

export const DEFAULT_SIDE_CHAT_INSTRUCTIONS =
  "You are a focused side chat branched from a main conversation. Help the user explore, verify, or clarify the quoted excerpt using the parent conversation context. Stay concise and do not modify files unless the user explicitly asks.";

export const quoteStyleSchema = z.enum(["blockquote", "xml"]);
export type QuoteStyle = z.output<typeof quoteStyleSchema>;

export const sideChatPlacementSchema = z.enum(["beside", "explorer", "split-right"]);
export type SideChatPlacement = z.output<typeof sideChatPlacementSchema>;

export const contextDepthSchema = z.enum(["none", "last-turn", "recent", "full"]);
export type ContextDepth = z.output<typeof contextDepthSchema>;

export const maxContextCharsSchema = z.enum(["4000", "16000", "32000", "64000"]);
export type MaxContextCharsOption = z.output<typeof maxContextCharsSchema>;

export const quoteSettingsSchema = z.object({
  floatingToolbar: z.boolean().default(true),
  sideChatPlacement: sideChatPlacementSchema.default("beside"),
  contextDepth: contextDepthSchema.default("recent"),
  maxContextChars: maxContextCharsSchema.default("16000"),
  quoteStyle: quoteStyleSchema.default("blockquote"),
  prefillSideChatQuote: z.boolean().default(true),
  modelOverride: z.string().max(200).default(""),
  sideChatInstructions: z.string().max(4000).default(DEFAULT_SIDE_CHAT_INSTRUCTIONS),
});

export type QuoteSettingsValues = z.output<typeof quoteSettingsSchema>;

export const DEFAULT_QUOTE_SETTINGS: QuoteSettingsValues = quoteSettingsSchema.parse({});

export const quoteSettings = defineSettings({
  id: "preferences",
  scope: "host",
  version: 1,
  schema: quoteSettingsSchema,
});

export const sideChatContextItemSchema = z.object({
  parentAgentId: z.string(),
  parentTitle: z.string(),
  workspaceId: z.string(),
  quotedText: z.string(),
  seededTurns: z.number().int().nonnegative(),
  seededChars: z.number().int().nonnegative(),
  createdAt: z.string(),
});

export type SideChatContextItemData = z.output<typeof sideChatContextItemSchema>;

export const createSideChatRpc = defineRpc({
  name: "side_chat.create",
  input: z.object({
    workspaceId: z.string().min(1),
    parentAgentId: z.string().min(1),
    quotedText: z.string().max(32000).optional(),
    initialPrompt: z.string().max(32000).optional(),
    messageId: z.string().max(256).optional(),
  }),
  output: z.object({
    agentId: z.string(),
    title: z.string(),
    parentAgentId: z.string(),
    parentTitle: z.string(),
    seededTurns: z.number().int().nonnegative(),
    seededChars: z.number().int().nonnegative(),
    timelineCardAppended: z.boolean(),
  }),
});
