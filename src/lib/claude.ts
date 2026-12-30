import Anthropic from "@anthropic-ai/sdk";

// One place for the Claude models and for reading their answers, so a model retirement is a one-line change.
// (claude-sonnet-4-5 was retired on 2026-11-30 and broke the creator-search and calendar chats.)
export const MODEL_SMART = "claude-sonnet-5-5";
export const MODEL_FAST = "claude-haiku-5-5";

type Effort = "low" | "medium" | "high";

export interface ClaudeResult {
  /** All text blocks joined. Newer models can start a response with a `thinking` block, so never read content[0]. */
  text: string;
  stopReason: string | null;
}

/**
 * Ask Claude a single question and get the text back.
 * - Thinking is on by default for the current models and counts toward `maxTokens`, so callers should leave room
 *   for it (a few thousand) even when the answer itself is short; `effort` keeps the thinking light.
 * - No temperature/top_p/top_k: the current models reject non-default sampling values.
 */
export async function askClaude(opts: {
  model: string; prompt: string; maxTokens: number; system?: string; effort?: Effort;
}): Promise<ClaudeResult> {
  const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const params = {
    model: opts.model,
    max_tokens: opts.maxTokens,
    ...(opts.system ? { system: opts.system } : {}),
    // output_config.effort is newer than this SDK's types, but the API accepts it.
    ...(opts.effort ? { output_config: { effort: opts.effort } } : {}),
    messages: [{ role: "user" as const, content: opts.prompt }],
  };
  const response = await anthropic.messages.create(params as Anthropic.MessageCreateParamsNonStreaming);
  const text = response.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  return { text, stopReason: response.stop_reason ?? null };
}
