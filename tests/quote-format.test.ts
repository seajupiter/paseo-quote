import { describe, expect, it } from "vitest";
import {
  buildComposerPromptWithQuote,
  buildSideChatSystemPrompt,
  buildSideChatTitle,
  formatQuoteText,
  normalizeSelectedText,
  selectParentContext,
  splitReplyIntoBlocks,
  type ContextTurn,
} from "../shared/quote-format";

describe("normalizeSelectedText", () => {
  it("normalizes CRLF, strips trailing spaces, preserves indentation, and collapses excess blank lines", () => {
    const input = "\r\n  \r\n  function foo() {  \r\n    return 1;\r\n\r\n\r\n\r\n  }\r\n  \r\n";
    expect(normalizeSelectedText(input)).toBe("  function foo() {\n    return 1;\n\n  }");
  });

  it("returns empty string for whitespace-only input", () => {
    expect(normalizeSelectedText("  \n\t \u00a0 \n")).toBe("");
  });
});

describe("formatQuoteText", () => {
  it("formats multiline text as a continuous Markdown blockquote", () => {
    expect(formatQuoteText("Line one\n\nLine two", "blockquote")).toBe(
      "> Line one\n>\n> Line two",
    );
  });

  it("formats text as an XML quote block when requested", () => {
    expect(formatQuoteText("Alpha\nBeta", "xml")).toBe("<quote>\nAlpha\nBeta\n</quote>");
  });
});

describe("buildComposerPromptWithQuote", () => {
  it("inserts formatted quote into an empty composer with trailing blank line", () => {
    const res = buildComposerPromptWithQuote("", "Use mutex here", "blockquote");
    expect(res).toEqual({
      prompt: "> Use mutex here\n\n",
      cursorOffset: "> Use mutex here\n\n".length,
    });
  });

  it("appends cleanly after an existing draft without duplicating separators", () => {
    const first = buildComposerPromptWithQuote("Existing note", "Second quote", "blockquote");
    expect(first?.prompt).toBe("Existing note\n\n> Second quote\n\n");

    const alreadySpaced = buildComposerPromptWithQuote(
      "> First quote\n\n",
      "Second quote",
      "blockquote",
    );
    expect(alreadySpaced?.prompt).toBe("> First quote\n\n> Second quote\n\n");
    expect(alreadySpaced?.cursorOffset).toBe(alreadySpaced?.prompt.length);
  });
});

describe("buildSideChatTitle", () => {
  it("derives a concise title stripping markdown punctuation", () => {
    expect(buildSideChatTitle("## Fix race condition\nin worker", undefined, "Main")).toBe(
      "Side: Fix race condition",
    );
  });

  it("prefers initialPrompt when present", () => {
    expect(
      buildSideChatTitle("Some long quoted paragraph", "Why does this deadlock?", "Main"),
    ).toBe("Side: Why does this deadlock?");
  });

  it("falls back to parent title when neither quote nor prompt exists", () => {
    expect(buildSideChatTitle("", "", "Refactor auth middleware")).toBe(
      "Side: Refactor auth middleware",
    );
  });
});

describe("splitReplyIntoBlocks", () => {
  it("keeps fenced code blocks, display math, lists, headings, and paragraphs intact", () => {
    const md = [
      "## Summary",
      "",
      "First paragraph line 1",
      "First paragraph line 2",
      "",
      "```ts",
      "const x = 1;",
      "",
      "const y = 2;",
      "```",
      "",
      "$$",
      "a^2 + b^2 = c^2",
      "$$",
      "",
      "- item 1",
      "- item 2",
      "",
      "> cited note",
    ].join("\n");

    const blocks = splitReplyIntoBlocks(md);
    expect(blocks.map((b) => b.kind)).toEqual([
      "heading",
      "paragraph",
      "code",
      "math",
      "list",
      "quote",
    ]);
    expect(blocks[2].text).toContain("const x = 1;\n\nconst y = 2;");
    expect(blocks[3].text).toBe("$$\na^2 + b^2 = c^2\n$$");
  });
});

describe("selectParentContext and buildSideChatSystemPrompt", () => {
  const turns: ContextTurn[] = [
    { role: "user", text: "Question 1", messageId: "m1" },
    { role: "assistant", text: "Answer 1 about the lexer and token table", messageId: "m2" },
    { role: "user", text: "Question 2", messageId: "m3" },
    { role: "assistant", text: "Answer 2 about parser recovery", messageId: "m4" },
    { role: "user", text: "Question 3", messageId: "m5" },
    { role: "assistant", text: "Answer 3 about codegen", messageId: "m6" },
  ];

  it("returns empty transcript when depth is none", () => {
    const ctx = selectParentContext({ turns, depth: "none", maxChars: 10000 });
    expect(ctx.transcript).toBe("");
    expect(ctx.seededTurns).toBe(0);
  });

  it("selects the turn matching messageId when depth is last-turn", () => {
    const ctx = selectParentContext({
      turns,
      depth: "last-turn",
      maxChars: 10000,
      messageId: "m4",
    });
    expect(ctx.transcript).toBe("User:\nQuestion 2\n\nAssistant:\nAnswer 2 about parser recovery");
    expect(ctx.seededTurns).toBe(2);
    expect(ctx.sourceMessage).toBeNull();
  });

  it("includes older sourceMessage separately if char budget drops older turns", () => {
    const ctx = selectParentContext({
      turns,
      depth: "recent",
      maxChars: 120,
      quotedText: "lexer and token table",
    });
    expect(ctx.transcript).toContain("Answer 3 about codegen");
    expect(ctx.sourceMessage).toContain("Answer 1 about the lexer and token table");
  });

  it("assembles a structured system prompt with parent transcript and quoted excerpt", () => {
    const ctx = selectParentContext({
      turns,
      depth: "last-turn",
      maxChars: 10000,
      quotedText: "parser recovery",
    });
    const sys = buildSideChatSystemPrompt({
      instructions: "Be concise.",
      parentTitle: "Compiler work",
      parentAgentId: "agent_1",
      quotedText: "parser recovery",
      context: ctx,
    });
    expect(sys).toContain("Be concise.");
    expect(sys).toContain('parent conversation "Compiler work"');
    expect(sys).toContain("<parent_conversation>");
    expect(sys).toContain("<quoted_excerpt>\nparser recovery\n</quoted_excerpt>");
  });
});
