import type {
  PluginButtonContentProps,
  PluginButtonIconProps,
} from "@getpaseo/plugin/client";
import { Icon, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useMemo, useState, useSyncExternalStore } from "react";
import { Pressable, Text, View } from "react-native";
import { getActiveController } from "./store";
import { WebWorkspaceAnchor } from "./web";

/**
 * Header button icon mounted inside each workspace header. Also anchors the workspace's DOM
 * node on desktop/web so the selection toolbar identifies the visible workspace reliably.
 */
export function WorkspaceHeaderIcon(props: PluginButtonIconProps) {
  const controller = getActiveController();
  const icon = <Icon name="MessageSquarePlus" size={props.size} color={props.color} />;

  return (
    <WebWorkspaceAnchor
      workspaceId={props.workspaceId}
      theme={props.theme}
      controller={controller}
    >
      {icon}
    </WebWorkspaceAnchor>
  );
}

/**
 * Popover listing side chats in the current workspace, with quick open, new side chat, and archive.
 */
export function SideChatsPopover({
  workspaceId,
  theme,
  layout,
  close,
}: PluginButtonContentProps) {
  const toast = useToast();
  const controller = getActiveController();
  useSyncExternalStore(
    (listener) => (controller ? controller.subscribe(listener) : () => {}),
    () => controller?.getVersion() ?? 0,
  );

  const [creating, setCreating] = useState(false);
  const [archivingId, setArchivingId] = useState<string | null>(null);

  const sideChats = controller ? controller.getSideChatsForWorkspace(workspaceId) : [];
  const focusedAgent = controller ? controller.findFocusedAgentInWorkspace(workspaceId) : null;

  const styles = useMemo(
    () => ({
      container: {
        width: layout.compact ? undefined : 320,
        maxHeight: layout.compact ? 420 : 380,
        flex: layout.compact ? 1 : undefined,
        minHeight: 0,
        backgroundColor: theme.colors.surface1,
        padding: 12,
        gap: 10,
      },
      headerRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        gap: 8,
      },
      title: {
        color: theme.colors.foreground,
        fontSize: 14,
        fontWeight: "600" as const,
      },
      newBtn: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 5,
        borderRadius: 6,
        backgroundColor: theme.colors.accent,
        opacity: creating || !focusedAgent ? 0.5 : 1,
      },
      newBtnText: {
        color: theme.colors.accentForeground,
        fontSize: 12,
        fontWeight: "600" as const,
      },
      list: {
        gap: 6,
      },
      itemRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 8,
        padding: 9,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface0,
      },
      itemBody: {
        flex: 1,
        minWidth: 0,
        gap: 2,
      },
      itemTitle: {
        color: theme.colors.foreground,
        fontSize: 13,
        fontWeight: "500" as const,
      },
      itemMeta: {
        color: theme.colors.foregroundMuted,
        fontSize: 11,
      },
      archiveBtn: {
        padding: 6,
        borderRadius: 6,
      },
      emptyBox: {
        paddingVertical: 16,
        gap: 4,
      },
      emptyTitle: {
        color: theme.colors.foreground,
        fontSize: 13,
        fontWeight: "500" as const,
      },
      emptyHint: {
        color: theme.colors.foregroundMuted,
        fontSize: 12,
        lineHeight: 17,
      },
    }),
    [creating, focusedAgent, layout.compact, theme],
  );

  async function handleNewSideChat() {
    if (!controller || !focusedAgent || creating) return;
    setCreating(true);
    try {
      await controller.createAndOpenSideChat({
        workspaceId,
        parentAgentId: focusedAgent.id,
      });
      close();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not open side chat.");
    } finally {
      setCreating(false);
    }
  }

  function handleOpenSideChat(agentId: string) {
    if (!controller) return;
    const pref = controller.getSettings().sideChatPlacement;
    const placement = pref === "explorer" ? ({ type: "explorer" } as const) : ({ type: "beside" } as const);
    controller.openAgentTab(workspaceId, agentId, placement);
    close();
  }

  async function handleArchive(agentId: string) {
    if (!controller || archivingId) return;
    setArchivingId(agentId);
    try {
      await controller.archiveSideChat(agentId);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not archive side chat.");
    } finally {
      setArchivingId(null);
    }
  }

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <Text style={styles.title}>Side chats ({sideChats.length})</Text>
        <Pressable
          accessibilityRole="button"
          disabled={creating || !focusedAgent}
          onPress={() => void handleNewSideChat()}
          style={styles.newBtn}
        >
          <Icon name="Plus" size={13} color={theme.colors.accentForeground} />
          <Text style={styles.newBtnText}>{creating ? "Opening…" : "New"}</Text>
        </Pressable>
      </View>

      <ScrollView style={{ flex: 1, minHeight: 0 }} contentContainerStyle={styles.list}>
        {sideChats.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyTitle}>No active side chats</Text>
            <Text style={styles.emptyHint}>
              Highlight any part of an agent reply to quote it or open a side chat, or use /aside in
              the composer.
            </Text>
          </View>
        ) : (
          sideChats.map((side) => {
            const parent = side.sideChatParentId ? controller?.getAgent(side.sideChatParentId) : null;
            return (
              <View key={side.id} style={styles.itemRow}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => handleOpenSideChat(side.id)}
                  style={styles.itemBody}
                >
                  <Text style={styles.itemTitle} numberOfLines={1}>
                    {side.title}
                  </Text>
                  <Text style={styles.itemMeta} numberOfLines={1}>
                    {parent ? `From ${parent.title}` : side.provider}
                    {side.quotedPreview ? ` · "${side.quotedPreview}"` : ""}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Archive ${side.title}`}
                  disabled={archivingId === side.id}
                  onPress={() => void handleArchive(side.id)}
                  style={styles.archiveBtn}
                >
                  <Icon
                    name="Archive"
                    size={14}
                    color={
                      archivingId === side.id
                        ? theme.colors.foregroundMuted
                        : theme.colors.foreground
                    }
                  />
                </Pressable>
              </View>
            );
          })
        )}
      </ScrollView>
    </View>
  );
}
