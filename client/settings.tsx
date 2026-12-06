import { useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import {
  Loading,
  ScrollView,
  SettingsAction,
  SettingsCard,
  SettingsInput,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
  type SettingsInputHandle,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { Text, View } from "react-native";
import {
  DEFAULT_QUOTE_SETTINGS,
  quoteSettings,
  type ContextDepth,
  type MaxContextCharsOption,
  type QuoteSettingsValues,
  type QuoteStyle,
  type SideChatPlacement,
} from "../shared/contracts";
import { getActiveController } from "./store";

const PLACEMENT_OPTIONS: readonly { label: string; value: SideChatPlacement }[] = [
  { label: "Side split pane", value: "beside" },
  { label: "Explorer sidebar", value: "explorer" },
  { label: "Split right of active pane", value: "split-right" },
];

const CONTEXT_DEPTH_OPTIONS: readonly { label: string; value: ContextDepth }[] = [
  { label: "Recent conversation (up to 12 messages)", value: "recent" },
  { label: "Last turn only", value: "last-turn" },
  { label: "Full history (up to char limit)", value: "full" },
  { label: "Quote only (no parent transcript)", value: "none" },
];

const MAX_CONTEXT_OPTIONS: readonly { label: string; value: MaxContextCharsOption }[] = [
  { label: "4,000 chars (~1K tokens)", value: "4000" },
  { label: "16,000 chars (~4K tokens)", value: "16000" },
  { label: "32,000 chars (~8K tokens)", value: "32000" },
  { label: "64,000 chars (~16K tokens)", value: "64000" },
];

const QUOTE_STYLE_OPTIONS: readonly { label: string; value: QuoteStyle }[] = [
  { label: "Markdown blockquote (> ...)", value: "blockquote" },
  { label: "XML quote block (<quote>...</quote>)", value: "xml" },
];

export function QuoteSettingsScreen({ theme, layout }: PluginSurfaceProps) {
  const settings = useSettings(quoteSettings);
  const toast = useToast();
  const controller = getActiveController();

  const readyValues = settings.status === "ready" ? settings.values : DEFAULT_QUOTE_SETTINGS;
  const [modelDraft, setModelDraft] = useState(readyValues.modelOverride);
  const [instructionsDraft, setInstructionsDraft] = useState(readyValues.sideChatInstructions);
  const modelInputRef = useRef<SettingsInputHandle>(null);
  const instructionsInputRef = useRef<SettingsInputHandle>(null);

  useEffect(() => {
    if (settings.status === "ready") {
      controller?.updateCachedSettings(settings.values);
      setModelDraft(settings.values.modelOverride);
      setInstructionsDraft(settings.values.sideChatInstructions);
      modelInputRef.current?.replaceText(settings.values.modelOverride);
      instructionsInputRef.current?.replaceText(settings.values.sideChatInstructions);
    }
  }, [controller, settings.status, settings.status === "ready" ? settings.revision : ""]);

  const styles = useMemo(
    () => ({
      screen: {
        flex: 1,
        backgroundColor: theme.colors.surface0,
      },
      content: {
        padding: layout.compact ? 16 : 24,
        gap: 16,
      },
      error: {
        color: theme.colors.statusDanger,
        fontSize: 13,
      },
    }),
    [layout.compact, theme],
  );

  if (settings.status === "loading") {
    return (
      <View style={[styles.screen, { justifyContent: "center", alignItems: "center" }]}>
        <Loading />
      </View>
    );
  }

  if (settings.status === "error") {
    return (
      <View style={[styles.screen, styles.content]}>
        <Text style={styles.error}>Failed to load settings: {settings.error}</Text>
      </View>
    );
  }

  const values = settings.status === "ready" ? settings.values : DEFAULT_QUOTE_SETTINGS;
  const revision = settings.revision;

  async function savePatch(patch: Partial<QuoteSettingsValues>) {
    const next: QuoteSettingsValues = { ...values, ...patch };
    const ok = await settings.save(next, revision);
    if (ok) {
      controller?.updateCachedSettings(next);
      toast.show("Settings saved", { variant: "success" });
    } else if (settings.saveError) {
      toast.error(settings.saveError);
    }
  }

  async function handleReset() {
    const ok = await settings.reset();
    if (ok) {
      controller?.updateCachedSettings(DEFAULT_QUOTE_SETTINGS);
      toast.show("Settings reset to defaults", { variant: "success" });
    }
  }

  const modelError =
    modelDraft.trim().length > 0 && !/^[^/\s]+\/[^/\s]+$/.test(modelDraft.trim())
      ? 'Use "provider/model" format, or leave empty to inherit parent.'
      : null;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      {settings.status === "invalid" ? (
        <Text style={styles.error}>Stored settings were invalid: {settings.error}</Text>
      ) : null}

      <SettingsSection title="Selection and quoting">
        <SettingsCard>
          <SettingsSwitch
            label="Floating selection toolbar"
            hint="Show Quote and Side chat buttons above highlighted text on desktop and web."
            value={values.floatingToolbar}
            disabled={settings.saving}
            onValueChange={(floatingToolbar) => void savePatch({ floatingToolbar })}
          />
          <SettingsSelect
            label="Quote format"
            hint="How quoted excerpts are inserted into the composer."
            value={values.quoteStyle}
            options={QUOTE_STYLE_OPTIONS}
            disabled={settings.saving}
            onValueChange={(quoteStyle) => void savePatch({ quoteStyle })}
          />
          <SettingsSwitch
            label="Prefill quote in side chat composer"
            hint="Place the selected quote in the new side chat composer in addition to its context card."
            value={values.prefillSideChatQuote}
            disabled={settings.saving}
            onValueChange={(prefillSideChatQuote) => void savePatch({ prefillSideChatQuote })}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="Side chats">
        <SettingsCard>
          <SettingsSelect
            label="Side chat placement"
            hint="Where new side chats open in the workspace layout."
            value={values.sideChatPlacement}
            options={PLACEMENT_OPTIONS}
            disabled={settings.saving}
            onValueChange={(sideChatPlacement) => void savePatch({ sideChatPlacement })}
          />
          <SettingsSelect
            label="Parent context depth"
            hint="How much of the parent conversation is seeded into each side chat."
            value={values.contextDepth}
            options={CONTEXT_DEPTH_OPTIONS}
            disabled={settings.saving}
            onValueChange={(contextDepth) => void savePatch({ contextDepth })}
          />
          <SettingsSelect
            label="Context size cap"
            hint="Maximum characters of parent history injected into a side chat system prompt."
            value={values.maxContextChars}
            options={MAX_CONTEXT_OPTIONS}
            disabled={settings.saving}
            onValueChange={(maxContextChars) => void savePatch({ maxContextChars })}
          />
          <SettingsInput
            ref={modelInputRef}
            label="Side chat model override"
            hint='Optional "provider/model" (for example claude/claude-sonnet-4-5). Leave blank to inherit the parent agent.'
            initialValue={values.modelOverride}
            placeholder="Inherit parent agent"
            error={modelError}
            disabled={settings.saving}
            onChangeText={setModelDraft}
          />
          <SettingsAction
            label="Apply model override"
            actionLabel="Save"
            disabled={settings.saving || modelError !== null || modelDraft.trim() === values.modelOverride}
            onPress={() => void savePatch({ modelOverride: modelDraft.trim() })}
          />
          <SettingsInput
            ref={instructionsInputRef}
            label="Side chat system instructions"
            hint="Base guidance prepended to every side chat."
            initialValue={values.sideChatInstructions}
            disabled={settings.saving}
            onChangeText={setInstructionsDraft}
          />
          <SettingsAction
            label="Apply instructions"
            actionLabel="Save"
            disabled={
              settings.saving ||
              instructionsDraft.trim() === values.sideChatInstructions.trim()
            }
            onPress={() => void savePatch({ sideChatInstructions: instructionsDraft.trim() })}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="Reset">
        <SettingsCard>
          <SettingsAction
            label="Restore defaults"
            hint="Reset all Quote & Side Chat preferences to their default values."
            actionLabel="Reset"
            disabled={settings.saving}
            onPress={() => void handleReset()}
          />
        </SettingsCard>
      </SettingsSection>
    </ScrollView>
  );
}
