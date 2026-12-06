import type { PluginServerContext } from "@getpaseo/plugin/server";
import { createSideChatRpc, quoteSettings } from "./shared/contracts";
import { createSideChatHandler } from "./server/side-chat";

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(quoteSettings);

  server.handle(createSideChatRpc, async (input, context) => {
    return createSideChatHandler(input, context, settings);
  });

  return () => {};
}
