import type { PluginTheme } from "@getpaseo/plugin";
import {
  useAgent,
  useComposer,
  usePaseo,
  useWorkspaceLayout,
  type PluginAgentPanelProps,
  type PluginComposerItemProps,
} from "@getpaseo/plugin/client";
import {
  Action,
  Icon,
  Loading,
  Modal,
  ScrollView,
  TextInput,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Pressable, Text, View } from "react-native";
import {
  buildComposerPromptWithQuote,
  normalizeSelectedText,
  splitReplyIntoBlocks,
  truncateText,
  type ReplyBlock,
} from "../shared/quote-format";
import { getActiveController } from "./store";
import { getVisibleWorkspaceId } from "./web";

interface AssistantReplyEntry {
  id: string;
  text: string;
  messageId?: string;
  blocks: ReplyBlock[];
}

interface QuotePickerBodyProps {
  workspaceId: string | null;
  agentId: string | null;
  theme: PluginTheme;
  compact: boolean;
  onQuoteDirectly?: (text: string) => Promise<void>;
  onDone?: () => void;
}

export function QuotePickerBody({
  workspaceId,
  agentId,
  theme,
  compact,
  onQuoteDirectly,
  onDone,
}: QuotePickerBodyProps) {
  const paseo = usePaseo();
  const toast = useToast();
  const controller = getActiveController();
  useSyncExternalStore(
    (listener) => (controller ? controller.subscribe(listener) : () => {}),
    () => controller?.getVersion() ?? 0,
  );

  const [replies, setReplies] = useState<AssistantReplyEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [replyIndex, setReplyIndex] = useState(0);
  const [selectedBlockIds, setSelectedBlockIds] = useState<string[]>([]);
  const [draftExcerpt, setDraftExcerpt] = useState("");
  const [submitting, setSubmitting] = useState<"quote" | "side" | "append-side" | null>(null);

  const loadReplies = useCallback(async () => {
    if (!agentId) {
      setReplies([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const page = await paseo.agents.ref(agentId).timeline.refetch({
        direction: "tail",
        limit: 40,
        projection: "projected",
        wholeTurns: true,
      });
      const collected: AssistantReplyEntry[] = [];
      for (let i = page.entries.length - 1; i >= 0; i -= 1) {
        const entry = page.entries[i];
        if (entry.item.type !== "assistant_message") continue;
        const text = normalizeSelectedText(entry.item.text);
        if (!text) continue;
        collected.push({
          id: `${entry.seqStart}-${entry.seqEnd}`,
          text,
          messageId: entry.item.messageId,
          blocks: splitReplyIntoBlocks(text),
        });
        if (collected.length >= 6) break;
      }
      setReplies(collected);
      setReplyIndex(0);
      setSelectedBlockIds([]);
      setDraftExcerpt("");
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Could not load recent replies.");
    } finally {
      setLoading(false);
    }
  }, [agentId, paseo]);

  useEffect(() => {
    void loadReplies();
  }, [loadReplies]);

  const activeReply = replies[replyIndex] ?? null;

  const openSideChat = useMemo(() => {
    if (!controller || !workspaceId || !agentId) return null;
    return controller.findOpenSideChatForParent(workspaceId, agentId);
  }, [agentId, controller, workspaceId]);

  const toggleBlock = useCallback(
    (block: ReplyBlock) => {
      if (!activeReply) return;
      setSelectedBlockIds((prev) => {
        const nextSet = new Set(prev);
        if (nextSet.has(block.id)) nextSet.delete(block.id);
        else nextSet.add(block.id);

        const ordered = activeReply.blocks
          .filter((b) => nextSet.has(b.id))
          .map((b) => b.id);
        const combined = activeReply.blocks
          .filter((b) => nextSet.has(b.id))
          .map((b) => b.text)
          .join("\n\n");
        setDraftExcerpt(combined);
        return ordered;
      });
    },
    [activeReply],
  );

  const selectFullReply = useCallback(() => {
    if (!activeReply) return;
    setSelectedBlockIds(activeReply.blocks.map((b) => b.id));
    setDraftExcerpt(activeReply.text);
  }, [activeReply]);

  const clearSelection = useCallback(() => {
    setSelectedBlockIds([]);
    setDraftExcerpt("");
  }, []);

  const styles = useMemo(
    () => ({
      root: {
        flex: 1,
        gap: compact ? 10 : 12,
      },
      row: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        gap: 8,
        flexWrap: "wrap" as const,
      },
      chipRow: {
        flexDirection: "row" as const,
        gap: 6,
      },
      chip: (active: boolean) => ({
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 7,
        borderWidth: 1,
        borderColor: active ? theme.colors.accent : theme.colors.border,
        backgroundColor: active ? theme.colors.accent : theme.colors.surface2,
      }),
      chipText: (active: boolean) => ({
        color: active ? theme.colors.accentForeground : theme.colors.foreground,
        fontSize: 12,
        fontWeight: "500" as const,
      }),
      linkText: {
        color: theme.colors.accent,
        fontSize: 12,
        fontWeight: "500" as const,
      },
      muted: {
        color: theme.colors.foregroundMuted,
        fontSize: 13,
      },
      errorText: {
        color: theme.colors.statusDanger,
        fontSize: 13,
      },
      blockList: {
        gap: 6,
      },
      blockCard: (selected: boolean) => ({
        borderRadius: 8,
        borderWidth: 1,
        borderColor: selected ? theme.colors.accent : theme.colors.border,
        backgroundColor: selected ? theme.colors.surface2 : theme.colors.surface1,
        padding: 10,
        gap: 4,
      }),
      blockHeader: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
      },
      blockKind: {
        color: theme.colors.foregroundMuted,
        fontSize: 11,
        fontWeight: "600" as const,
        textTransform: "uppercase" as const,
      },
      blockText: {
        color: theme.colors.foreground,
        fontSize: 13,
        lineHeight: 18,
      },
      sectionLabel: {
        color: theme.colors.foregroundMuted,
        fontSize: 12,
        fontWeight: "600" as const,
      },
      input: {
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface2,
        color: theme.colors.foreground,
        borderRadius: 8,
        paddingHorizontal: 10,
        paddingVertical: 8,
        fontSize: 13,
        minHeight: 72,
        maxHeight: 140,
        textAlignVertical: "top" as const,
      },
      actionsRow: {
        flexDirection: "row" as const,
        flexWrap: "wrap" as const,
        gap: 8,
        paddingTop: 4,
      },
      primaryBtn: (disabled: boolean) => ({
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "center" as const,
        gap: 6,
        paddingHorizontal: 12,
        paddingVertical: 9,
        borderRadius: 8,
        backgroundColor: theme.colors.accent,
        opacity: disabled ? 0.5 : 1,
      }),
      primaryBtnText: {
        color: theme.colors.accentForeground,
        fontSize: 13,
        fontWeight: "600" as const,
      },
      secondaryBtn: (disabled: boolean) => ({
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "center" as const,
        gap: 6,
        paddingHorizontal: 12,
        paddingVertical: 9,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface2,
        opacity: disabled ? 0.5 : 1,
      }),
      secondaryBtnText: {
        color: theme.colors.foreground,
        fontSize: 13,
        fontWeight: "500" as const,
      },
    }),
    [compact, theme],
  );

  const cleanExcerpt = normalizeSelectedText(draftExcerpt);
  const canSubmit = cleanExcerpt.length > 0 && submitting === null;

  async function handleQuote() {
    if (!canSubmit) return;
    setSubmitting("quote");
    try {
      if (onQuoteDirectly) {
        await onQuoteDirectly(cleanExcerpt);
      } else if (controller) {
        const ok = await controller.quoteIntoAgentComposer({
          agentId: agentId ?? undefined,
          text: cleanExcerpt,
        });
        if (!ok) {
          toast.error("Could not find an active composer for this agent.");
          return;
        }
      }
      onDone?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not insert quote.");
    } finally {
      setSubmitting(null);
    }
  }

  async function handleSideChat() {
    if (!canSubmit || !controller || !workspaceId || !agentId) return;
    setSubmitting("side");
    try {
      await controller.createAndOpenSideChat({
        workspaceId,
        parentAgentId: agentId,
        quotedText: cleanExcerpt,
        messageId: activeReply?.messageId,
      });
      toast.show("Opened side chat", { variant: "success" });
      onDone?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not open side chat.");
    } finally {
      setSubmitting(null);
    }
  }

  async function handleAppendOpenSideChat() {
    if (!canSubmit || !controller || !workspaceId || !openSideChat) return;
    setSubmitting("append-side");
    try {
      const ok = await controller.quoteIntoAgentComposer({
        agentId: openSideChat.agentId,
        text: cleanExcerpt,
      });
      if (!ok) {
        toast.error("Could not reach the open side chat composer.");
        return;
      }
      controller.openAgentTab(workspaceId, openSideChat.agentId);
      onDone?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not quote into side chat.");
    } finally {
      setSubmitting(null);
    }
  }

  if (loading) {
    return (
      <View style={{ minHeight: 120, justifyContent: "center", alignItems: "center" }}>
        <Loading />
      </View>
    );
  }

  if (loadError) {
    return (
      <View style={styles.root}>
        <Text style={styles.errorText}>{loadError}</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => void loadReplies()}
          style={styles.secondaryBtn(false)}
        >
          <Icon name="RefreshCw" size={14} color={theme.colors.foreground} />
          <Text style={styles.secondaryBtnText}>Retry</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      {replies.length > 0 ? (
        <>
          <View style={styles.row}>
            <ScrollView horizontal style={{ flexGrow: 0 }}>
              <View style={styles.chipRow}>
                {replies.map((reply, idx) => (
                  <Pressable
                    key={reply.id}
                    accessibilityRole="button"
                    onPress={() => {
                      setReplyIndex(idx);
                      setSelectedBlockIds([]);
                      setDraftExcerpt("");
                    }}
                    style={styles.chip(idx === replyIndex)}
                  >
                    <Text style={styles.chipText(idx === replyIndex)}>
                      {idx === 0 ? "Latest reply" : `Reply -${idx}`}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </ScrollView>
            <View style={styles.chipRow}>
              <Pressable accessibilityRole="button" onPress={selectFullReply}>
                <Text style={styles.linkText}>Select all</Text>
              </Pressable>
              {selectedBlockIds.length > 0 ? (
                <Pressable accessibilityRole="button" onPress={clearSelection}>
                  <Text style={styles.linkText}>Clear</Text>
                </Pressable>
              ) : null}
            </View>
          </View>

          <Text style={styles.sectionLabel}>
            Tap blocks to quote (or edit the excerpt below)
          </Text>

          <View style={styles.blockList}>
            {activeReply?.blocks.map((block) => {
              const selected = selectedBlockIds.includes(block.id);
              return (
                <Pressable
                  key={block.id}
                  accessibilityRole="button"
                  onPress={() => toggleBlock(block)}
                  style={styles.blockCard(selected)}
                >
                  <View style={styles.blockHeader}>
                    <Text style={styles.blockKind}>{block.kind}</Text>
                    {selected ? (
                      <Icon name="Check" size={14} color={theme.colors.accent} />
                    ) : null}
                  </View>
                  <Text style={styles.blockText} numberOfLines={4}>
                    {block.preview}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </>
      ) : (
        <Text style={styles.muted}>
          No assistant replies yet. Paste or type an excerpt below to quote or start a side chat.
        </Text>
      )}

      <Text style={styles.sectionLabel}>Excerpt</Text>
      <TextInput
        multiline
        value={draftExcerpt}
        onChangeText={setDraftExcerpt}
        placeholder="Select blocks above or paste text to quote..."
        placeholderTextColor={theme.colors.foregroundMuted}
        style={styles.input}
      />

      <View style={styles.actionsRow}>
        <Pressable
          accessibilityRole="button"
          disabled={!canSubmit}
          onPress={() => void handleQuote()}
          style={styles.primaryBtn(!canSubmit)}
        >
          <Icon name="Quote" size={14} color={theme.colors.accentForeground} />
          <Text style={styles.primaryBtnText}>
            {submitting === "quote" ? "Quoting…" : "Quote into prompt"}
          </Text>
        </Pressable>

        {workspaceId && agentId ? (
          <Pressable
            accessibilityRole="button"
            disabled={!canSubmit}
            onPress={() => void handleSideChat()}
            style={styles.secondaryBtn(!canSubmit)}
          >
            <Icon name="MessageSquarePlus" size={14} color={theme.colors.foreground} />
            <Text style={styles.secondaryBtnText}>
              {submitting === "side" ? "Opening…" : "Follow up in side chat"}
            </Text>
          </Pressable>
        ) : null}

        {openSideChat ? (
          <Pressable
            accessibilityRole="button"
            disabled={!canSubmit}
            onPress={() => void handleAppendOpenSideChat()}
            style={styles.secondaryBtn(!canSubmit)}
          >
            <Icon name="ArrowUpRight" size={14} color={theme.colors.foreground} />
            <Text style={styles.secondaryBtnText}>
              {submitting === "append-side"
                ? "Sending…"
                : `To ${truncateText(openSideChat.title, 20)}`}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

/**
 * Composer toolbar control for quoting from the current agent's replies or opening a side chat.
 * Works on desktop, web, iOS, and Android.
 */
export function QuoteComposerItem({ theme, layout }: PluginComposerItemProps) {
  const composer = useComposer();
  const [open, setOpen] = useState(false);
  const controller = getActiveController();
  useSyncExternalStore(
    (listener) => (controller ? controller.subscribe(listener) : () => {}),
    () => controller?.getVersion() ?? 0,
  );

  // Sync theme into the controller so desktop floating toolbar tracks light/dark changes too.
  useEffect(() => {
    controller?.updateTheme(theme);
  }, [controller, theme]);

  if (composer.context !== "agent") {
    return null;
  }

  // Resolve the currently focused agent on the active workspace for the modal picker.
  const activeWorkspaceId = getVisibleWorkspaceId() ?? controller?.getLastActiveWorkspaceId() ?? null;
  const focusedTarget = controller
    ? controller.resolveAgentForSelection({
        workspaceId: activeWorkspaceId,
        inExplorer: false,
        mainChatIndex: -1,
        mainChatCount: 0,
      })
    : null;

  async function quoteIntoThisComposer(text: string) {
    const style = controller?.getSettings().quoteStyle ?? "blockquote";
    const next = buildComposerPromptWithQuote(composer.prompt, text, style);
    if (!next) return;
    composer.setPrompt(next.prompt);
    setOpen(false);
    try {
      await composer.focus({
        selection: { start: next.cursorOffset, end: next.cursorOffset },
      });
    } catch {
      // Draft text is preserved even if focus rejects while closing modal.
    }
  }

  return (
    <>
      <Action
        title="Quote reply"
        icon="Quote"
        onPress={() => setOpen(true)}
      />
      <Modal
        title="Quote or follow up"
        icon={<Icon name="Quote" size={18} color={theme.colors.foreground} />}
        open={open}
        onOpenChange={setOpen}
      >
        <Modal.Content>
          {open ? (
            <QuotePickerBody
              workspaceId={focusedTarget?.workspaceId ?? null}
              agentId={focusedTarget?.agentId ?? null}
              theme={theme}
              compact={layout.compact}
              onQuoteDirectly={quoteIntoThisComposer}
              onDone={() => setOpen(false)}
            />
          ) : null}
        </Modal.Content>
      </Modal>
    </>
  );
}

/**
 * Agent panel version of the Quote & Side Chat picker, opened from Command Center when no
 * desktop text selection is active.
 */
export function QuotePickerPanel({
  theme,
  layout,
  workspaceId,
  params,
  tab,
}: PluginAgentPanelProps) {
  const workspaceLayout = useWorkspaceLayout(workspaceId);
  const agent = useAgent(params.agentId, (a) => ({ id: a.id, title: a.title, provider: a.provider }));

  const styles = useMemo(
    () => ({
      screen: {
        flex: 1,
        backgroundColor: theme.colors.surface0,
      },
      content: {
        padding: layout.compact ? 14 : 20,
        gap: 12,
      },
      heading: {
        color: theme.colors.foreground,
        fontSize: layout.compact ? 16 : 18,
        fontWeight: "600" as const,
      },
      sub: {
        color: theme.colors.foregroundMuted,
        fontSize: 13,
      },
    }),
    [layout.compact, theme],
  );

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.heading}>Quote or follow up</Text>
      <Text style={styles.sub}>
        From {agent?.title || agent?.provider || "agent"}
      </Text>
      <QuotePickerBody
        workspaceId={workspaceId}
        agentId={params.agentId}
        theme={theme}
        compact={layout.compact}
        onDone={() => {
          try {
            workspaceLayout.close(tab.id);
          } catch {
            // Ignore if tab is already closed.
          }
        }}
      />
    </ScrollView>
  );
}
