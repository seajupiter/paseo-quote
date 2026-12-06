import type { PluginClientContext } from "@getpaseo/plugin/client";
import { SIDE_CHAT_TIMELINE_KIND, sideChatContextItemSchema } from "./shared/contracts";
import { QuoteComposerItem, QuotePickerPanel } from "./client/quote-picker";
import { QuoteSettingsScreen } from "./client/settings";
import { SideChatsPopover, WorkspaceHeaderIcon } from "./client/side-chats-popover";
import { QuotePluginController, setActiveController } from "./client/store";
import { SideChatContextCard } from "./client/timeline-card";
import {
  clearWebSelection,
  getActiveWebSelection,
  installSelectionToolbar,
} from "./client/web";

export default function contribute(client: PluginClientContext) {
  const controller = new QuotePluginController(client, {
    HeaderIcon: WorkspaceHeaderIcon,
    HeaderPopover: SideChatsPopover,
  });
  setActiveController(controller);
  controller.start();

  const removeSelectionToolbar = installSelectionToolbar(controller);

  const removeTimelineRenderer = client.addTimelineRenderer({
    kind: SIDE_CHAT_TIMELINE_KIND,
    version: 1,
    schema: sideChatContextItemSchema,
    Component: SideChatContextCard,
  });

  const removeComposerItem = client.addComposerItem({
    id: "quote-reply",
    Component: QuoteComposerItem,
  });

  const removePickerPanel = client.addAgentPanel({
    id: "quote-picker",
    title: "Quote & Side Chat",
    icon: "Quote",
    locations: ["workspace", "explorer"],
    Component: QuotePickerPanel,
  });

  const removeAsideSlash = client.addSlashCommand({
    name: "aside",
    description: "Follow up in a context-seeded side chat without interrupting this agent",
    argumentHint: "[question]",
    context: "agent",
    async onSubmit({ args, agent, workspace }) {
      const selection = getActiveWebSelection();
      const quotedText = selection?.text;
      await controller.createAndOpenSideChat({
        workspaceId: workspace.id,
        parentAgentId: agent.id,
        quotedText,
        initialPrompt: args.trim() || undefined,
        messageId: selection?.messageId,
      });
      if (selection) clearWebSelection();
    },
  });

  const removeQuoteCommand = client.addCommandCenterItem({
    id: "quote-from-reply",
    title: "Quote from agent reply",
    icon: "Quote",
    keywords: ["quote", "reply", "selection", "excerpt", "follow up"],
    context: "agent",
    async onSelect({ agent, workspaceLayout }) {
      const selection = getActiveWebSelection();
      if (selection?.text) {
        const ok = await controller.quoteIntoAgentComposer({
          agentId: agent.id,
          text: selection.text,
        });
        if (ok) {
          clearWebSelection();
          return;
        }
      }
      workspaceLayout.open(
        { panelId: "quote-picker", params: { agentId: agent.id } },
        { placement: { type: "explorer" } },
      );
    },
  });

  const removeSideChatCommand = client.addCommandCenterItem({
    id: "follow-up-in-side-chat",
    title: "Follow up in side chat",
    icon: "MessageSquarePlus",
    keywords: ["side chat", "aside", "branch", "quote", "follow up"],
    context: "agent",
    async onSelect({ agent, workspace }) {
      const selection = getActiveWebSelection();
      await controller.createAndOpenSideChat({
        workspaceId: workspace.id,
        parentAgentId: agent.id,
        quotedText: selection?.text,
        messageId: selection?.messageId,
      });
      if (selection) clearWebSelection();
    },
  });

  const removeSettings = client.addSettingsScreen({
    id: "preferences",
    title: "Quote & Side Chat",
    icon: "Quote",
    Component: QuoteSettingsScreen,
  });

  return () => {
    removeSettings();
    removeSideChatCommand();
    removeQuoteCommand();
    removeAsideSlash();
    removePickerPanel();
    removeComposerItem();
    removeTimelineRenderer();
    removeSelectionToolbar();
    controller.dispose();
    setActiveController(null);
  };
}
