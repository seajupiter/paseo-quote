import type { QuoteStyle } from "./contracts";

export interface ReplyBlock {
  id: string;
  kind: "code" | "math" | "heading" | "quote" | "list" | "paragraph";
  text: string;
  preview: string;
}

export interface ContextTurn {
  role: "user" | "assistant";
  text: string;
  messageId?: string;
}

export interface BuiltSideChatContext {
  transcript: string;
  sourceMessage: string | null;
  seededTurns: number;
  seededChars: number;
}

/**
 * Normalizes selected text while preserving internal indentation (important for code snippets).
 */
export function normalizeSelectedText(raw: string): string {
  const normalized = raw.replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ");
  const rawLines = normalized.split("\n").map((line) => line.replace(/[ \t]+$/g, ""));

  let start = 0;
  while (start < rawLines.length && rawLines[start].trim().length === 0) {
    start += 1;
  }
  let end = rawLines.length - 1;
  while (end >= start && rawLines[end].trim().length === 0) {
    end -= 1;
  }
  if (start > end) return "";

  const sliced = rawLines.slice(start, end + 1);
  // Collapse runs of 3+ empty lines down to a single empty line.
  const collapsed: string[] = [];
  let blankRun = 0;
  for (const line of sliced) {
    if (line.trim().length === 0) {
      blankRun += 1;
      if (blankRun <= 1) collapsed.push("");
    } else {
      blankRun = 0;
      collapsed.push(line);
    }
  }
  return collapsed.join("\n");
}

/**
 * Formats selected text as either a Markdown blockquote or a fenced <quote> block.
 */
export function formatQuoteText(raw: string, style: QuoteStyle = "blockquote"): string {
  const clean = normalizeSelectedText(raw);
  if (!clean) return "";

  if (style === "xml") {
    return `<quote>\n${clean}\n</quote>`;
  }

  return clean
    .split("\n")
    .map((line) => (line.length > 0 ? `> ${line}` : ">"))
    .join("\n");
}

/**
 * Combines an existing composer draft with a newly quoted excerpt, returning the next
 * prompt string and the cursor position ready for the user's follow-up typing.
 */
export function buildComposerPromptWithQuote(
  existingPrompt: string,
  rawSelection: string,
  style: QuoteStyle = "blockquote",
): { prompt: string; cursorOffset: number } | null {
  const formatted = formatQuoteText(rawSelection, style);
  if (!formatted) return null;

  const trimmedExisting = existingPrompt.trimEnd();
  if (trimmedExisting.length === 0) {
    const prompt = `${formatted}\n\n`;
    return { prompt, cursorOffset: prompt.length };
  }

  const separator = existingPrompt.endsWith("\n\n")
    ? ""
    : existingPrompt.endsWith("\n")
      ? "\n"
      : "\n\n";
  const prompt = `${existingPrompt}${separator}${formatted}\n\n`;
  return { prompt, cursorOffset: prompt.length };
}

/**
 * Builds a concise single-line title for a side chat tab.
 */
export function buildSideChatTitle(
  quotedText: string | undefined,
  initialPrompt: string | undefined,
  parentTitle: string,
): string {
  const source = normalizeSelectedText(initialPrompt || quotedText || "");
  if (!source) {
    const cleanParent = collapseWhitespace(parentTitle);
    return cleanParent ? `Side: ${truncateText(cleanParent, 36)}` : "Side chat";
  }

  const firstMeaningfulLine =
    source
      .split("\n")
      .map((line) =>
        line
          .replace(/^[#>*\-+\d.\s`]+/, "")
          .replace(/`+/g, "")
          .trim(),
      )
      .find((line) => line.length > 0) ?? source;

  const compact = collapseWhitespace(firstMeaningfulLine);
  return `Side: ${truncateText(compact, 40)}`;
}

export function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  if (maxLength <= 3) return text.slice(0, maxLength);
  return `${text.slice(0, maxLength - 1).trimEnd()}…`;
}

function collapseWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * Splits a Markdown assistant reply into discrete selectable blocks for the cross-platform
 * Quote & Side Chat picker modal, keeping fenced code blocks and display math intact.
 */
export function splitReplyIntoBlocks(markdown: string): ReplyBlock[] {
  const normalized = normalizeSelectedText(markdown);
  if (!normalized) return [];

  const lines = normalized.split("\n");
  const blocks: ReplyBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    // Skip blank lines between blocks.
    while (i < lines.length && lines[i].trim().length === 0) {
      i += 1;
    }
    if (i >= lines.length) break;

    const line = lines[i];

    // Fenced code block (``` or ~~~)
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      const fence = fenceMatch[1];
      const fenceChar = fence[0];
      const fenceLen = fence.length;
      const start = i;
      i += 1;
      while (i < lines.length) {
        const closeMatch = lines[i].match(new RegExp(`^\\s*${fenceChar}{${fenceLen},}\\s*$`));
        i += 1;
        if (closeMatch) break;
      }
      pushBlock(blocks, "code", lines.slice(start, i).join("\n"));
      continue;
    }

    // Display math block ($$ ... $$)
    if (/^\s*\$\$/.test(line)) {
      const start = i;
      const trimmed = line.trim();
      if (trimmed.length > 2 && trimmed.endsWith("$$")) {
        i += 1;
      } else {
        i += 1;
        while (i < lines.length) {
          const isEnd = lines[i].trim().endsWith("$$");
          i += 1;
          if (isEnd) break;
        }
      }
      pushBlock(blocks, "math", lines.slice(start, i).join("\n"));
      continue;
    }

    // Heading
    if (/^\s*#{1,6}\s+/.test(line)) {
      pushBlock(blocks, "heading", line);
      i += 1;
      continue;
    }

    // Blockquote run
    if (/^\s*>/.test(line)) {
      const start = i;
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        i += 1;
      }
      pushBlock(blocks, "quote", lines.slice(start, i).join("\n"));
      continue;
    }

    // List run
    if (/^\s*(?:[-*+]|\d+\.)\s+/.test(line)) {
      const start = i;
      i += 1;
      while (
        i < lines.length &&
        lines[i].trim().length > 0 &&
        (/^\s*(?:[-*+]|\d+\.)\s+/.test(lines[i]) || /^\s{2,}\S/.test(lines[i]))
      ) {
        i += 1;
      }
      pushBlock(blocks, "list", lines.slice(start, i).join("\n"));
      continue;
    }

    // Regular paragraph
    const start = i;
    i += 1;
    while (
      i < lines.length &&
      lines[i].trim().length > 0 &&
      !/^\s*(`{3,}|~{3,})/.test(lines[i]) &&
      !/^\s*\$\$/.test(lines[i]) &&
      !/^\s*#{1,6}\s+/.test(lines[i]) &&
      !/^\s*>/.test(lines[i]) &&
      !/^\s*(?:[-*+]|\d+\.)\s+/.test(lines[i])
    ) {
      i += 1;
    }
    pushBlock(blocks, "paragraph", lines.slice(start, i).join("\n"));
  }

  return blocks;
}

function pushBlock(blocks: ReplyBlock[], kind: ReplyBlock["kind"], text: string): void {
  const clean = normalizeSelectedText(text);
  if (!clean) return;
  blocks.push({
    id: `block-${blocks.length}`,
    kind,
    text: clean,
    preview: truncateText(collapseWhitespace(clean), 140),
  });
}

/**
 * Selects and caps parent conversation turns to fit within maxChars while preserving
 * chronological order and prioritizing the most recent turns.
 */
export function selectParentContext(input: {
  turns: readonly ContextTurn[];
  depth: "none" | "last-turn" | "recent" | "full";
  maxChars: number;
  quotedText?: string;
  messageId?: string;
}): BuiltSideChatContext {
  const { turns, depth, maxChars, quotedText, messageId } = input;
  if (depth === "none" || turns.length === 0 || maxChars <= 0) {
    return { transcript: "", sourceMessage: null, seededTurns: 0, seededChars: 0 };
  }

  // Locate the full source message containing the quote (by messageId first, then substring match).
  let sourceIndex = -1;
  if (messageId) {
    sourceIndex = turns.findIndex((t) => t.messageId === messageId);
  }
  const normalizedQuote = quotedText ? normalizeSelectedText(quotedText) : "";
  if (sourceIndex === -1 && normalizedQuote.length >= 8) {
    const probe = collapseWhitespace(normalizedQuote).slice(0, 120);
    for (let idx = turns.length - 1; idx >= 0; idx -= 1) {
      if (turns[idx].role !== "assistant") continue;
      if (collapseWhitespace(turns[idx].text).includes(probe)) {
        sourceIndex = idx;
        break;
      }
    }
  }

  let candidateTurns: ContextTurn[];
  if (depth === "last-turn") {
    // Keep the last user message + assistant reply (or the turn around sourceIndex).
    const anchor = sourceIndex >= 0 ? sourceIndex : turns.length - 1;
    let start = anchor;
    while (start > 0 && turns[start].role !== "user") {
      start -= 1;
    }
    candidateTurns = turns.slice(start, anchor + 1);
  } else if (depth === "recent") {
    // Keep up to the last 12 messages (roughly 6 user/assistant exchanges).
    candidateTurns = turns.slice(-12);
  } else {
    candidateTurns = [...turns];
  }

  // Format from newest backwards so the most recent turns always fit inside maxChars.
  const selectedFormatted: string[] = [];
  let totalChars = 0;
  let count = 0;
  let includedSourceInTranscript = false;
  const sourceTurn = sourceIndex >= 0 ? turns[sourceIndex] : null;

  for (let i = candidateTurns.length - 1; i >= 0; i -= 1) {
    const turn = candidateTurns[i];
    const header = turn.role === "user" ? "User:" : "Assistant:";
    const body = normalizeSelectedText(turn.text);
    if (!body) continue;

    const entry = `${header}\n${body}`;
    const separatorChars = selectedFormatted.length > 0 ? 2 : 0;
    if (totalChars + separatorChars + entry.length <= maxChars) {
      selectedFormatted.unshift(entry);
      totalChars += separatorChars + entry.length;
      count += 1;
      if (sourceTurn && turn === sourceTurn) {
        includedSourceInTranscript = true;
      }
    } else if (selectedFormatted.length === 0) {
      // Even the single newest turn is larger than maxChars; include a tail excerpt of it.
      const budget = Math.max(200, maxChars - header.length - 20);
      const clipped = `${header}\n…\n${body.slice(-budget)}`;
      selectedFormatted.unshift(clipped);
      totalChars = clipped.length;
      count = 1;
      if (sourceTurn && turn === sourceTurn) {
        includedSourceInTranscript = true;
      }
      break;
    } else {
      break;
    }
  }

  let sourceMessage: string | null = null;
  if (sourceTurn && !includedSourceInTranscript) {
    const body = normalizeSelectedText(sourceTurn.text);
    if (body) {
      const sourceBudget = Math.min(4000, Math.max(1000, Math.floor(maxChars / 3)));
      sourceMessage = body.length > sourceBudget ? `${body.slice(0, sourceBudget)}…` : body;
    }
  }

  const transcript = selectedFormatted.join("\n\n");
  return {
    transcript,
    sourceMessage,
    seededTurns: count,
    seededChars: transcript.length + (sourceMessage?.length ?? 0),
  };
}

/**
 * Builds the system prompt for a side chat child agent.
 */
export function buildSideChatSystemPrompt(input: {
  instructions: string;
  parentTitle: string;
  parentAgentId: string;
  quotedText?: string;
  context: BuiltSideChatContext;
}): string {
  const sections: string[] = [];

  const cleanInstructions = input.instructions.trim();
  if (cleanInstructions) {
    sections.push(cleanInstructions);
  }

  sections.push(
    `This side chat was branched from parent conversation "${input.parentTitle}" (agent ${input.parentAgentId}).`,
  );

  if (input.context.transcript) {
    sections.push(
      `<parent_conversation>\n${input.context.transcript}\n</parent_conversation>`,
    );
  }

  if (input.context.sourceMessage) {
    sections.push(
      `<source_assistant_message>\n${input.context.sourceMessage}\n</source_assistant_message>`,
    );
  }

  const cleanQuote = input.quotedText ? normalizeSelectedText(input.quotedText) : "";
  if (cleanQuote) {
    sections.push(
      `The user selected the following excerpt from the parent conversation to follow up on:\n<quoted_excerpt>\n${cleanQuote}\n</quoted_excerpt>`,
    );
  }

  return sections.join("\n\n");
}
