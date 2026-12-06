import {
  useWorkspaceLayout,
  type PluginTimelineItemProps,
} from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { SideChatContextItemData } from "../shared/contracts";
import { truncateText } from "../shared/quote-format";

const COLLAPSE_CHAR_LIMIT = 340;
const COLLAPSE_LINE_LIMIT = 6;

export function SideChatContextCard({
  item,
  theme,
  layout,
}: PluginTimelineItemProps<SideChatContextItemData>) {
  const { parentAgentId, parentTitle, workspaceId, quotedText, seededTurns } = item.data;
  const workspaceLayout = useWorkspaceLayout(workspaceId);
  const [expanded, setExpanded] = useState(false);

  const lines = useMemo(() => (quotedText ? quotedText.split("\n") : []), [quotedText]);
  const isLong = quotedText.length > COLLAPSE_CHAR_LIMIT || lines.length > COLLAPSE_LINE_LIMIT;
  const displayedQuote = useMemo(() => {
    if (!quotedText) return "";
    if (!isLong || expanded) return quotedText;
    const clippedLines = lines.slice(0, COLLAPSE_LINE_LIMIT).join("\n");
    return truncateText(clippedLines, COLLAPSE_CHAR_LIMIT);
  }, [expanded, isLong, lines, quotedText]);

  const styles = useMemo(
    () => ({
      card: {
        borderRadius: 10,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
        padding: layout.compact ? 10 : 12,
        gap: 8,
        marginVertical: 4,
      },
      headerRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        gap: 8,
      },
      titleRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 6,
        flex: 1,
        minWidth: 0,
      },
      titleText: {
        color: theme.colors.foreground,
        fontSize: 13,
        fontWeight: "600" as const,
        flexShrink: 1,
      },
      parentButton: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
        backgroundColor: theme.colors.surface2,
        borderWidth: 1,
        borderColor: theme.colors.border,
      },
      parentButtonText: {
        color: theme.colors.foreground,
        fontSize: 12,
        fontWeight: "500" as const,
      },
      quoteBox: {
        borderLeftWidth: 3,
        borderLeftColor: theme.colors.accent,
        paddingLeft: 10,
        paddingVertical: 2,
      },
      quoteText: {
        color: theme.colors.foreground,
        fontSize: 13,
        lineHeight: 19,
      },
      footerRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        gap: 8,
      },
      metaText: {
        color: theme.colors.foregroundMuted,
        fontSize: 12,
      },
      toggleText: {
        color: theme.colors.accent,
        fontSize: 12,
        fontWeight: "500" as const,
      },
    }),
    [theme, layout.compact],
  );

  const contextLabel =
    seededTurns > 0
      ? `Seeded with ${seededTurns} ${seededTurns === 1 ? "message" : "messages"} from parent`
      : "Quote context only";

  function handleJumpToParent() {
    try {
      workspaceLayout.open({ panelId: "paseo/agent", params: { agentId: parentAgentId } });
    } catch {
      // Parent tab or workspace may no longer be available.
    }
  }

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <Icon name="Quote" size={14} color={theme.colors.accent} />
          <Text style={styles.titleText} numberOfLines={1}>
            Side chat from {parentTitle}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Jump to parent chat ${parentTitle}`}
          onPress={handleJumpToParent}
          style={styles.parentButton}
        >
          <Icon name="CornerUpLeft" size={12} color={theme.colors.foreground} />
          <Text style={styles.parentButtonText}>Parent</Text>
        </Pressable>
      </View>

      {displayedQuote ? (
        <View style={styles.quoteBox}>
          <Text selectable style={styles.quoteText}>
            {displayedQuote}
          </Text>
        </View>
      ) : null}

      <View style={styles.footerRow}>
        <Text style={styles.metaText}>{contextLabel}</Text>
        {isLong ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => setExpanded((prev) => !prev)}
          >
            <Text style={styles.toggleText}>{expanded ? "Show less" : "Show more"}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
