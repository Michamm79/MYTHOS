// The live interpreter: Claude with structured output. Runs server-side only; credentials come from
// the environment (an `ant auth login` profile or ANTHROPIC_API_KEY) and never reach the browser.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { AbilityProposal } from "./proposal.js";
import { SYSTEM_PROMPT, buildUserPrompt, type PromptInput } from "./prompt.js";
import type { InterpretResult, Interpreter } from "./interpreter.js";

export const DEFAULT_MODEL = "claude-opus-5-5";

/** The one SDK call the interpreter makes, so tests can pass a stand-in client. */
export interface ParseClient {
  beta: { messages: { parse: Anthropic["beta"]["messages"]["parse"] } };
}

export interface ClaudeInterpreterOptions {
  client?: ParseClient;
  model?: string;
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
  maxTokens?: number;
}

export class ClaudeInterpreter implements Interpreter {
  readonly name: string;
  private readonly client: ParseClient;
  private readonly model: string;
  private readonly effort: NonNullable<ClaudeInterpreterOptions["effort"]>;
  private readonly maxTokens: number;

  constructor(opts: ClaudeInterpreterOptions = {}) {
    this.client = opts.client ?? new Anthropic();
    this.model = opts.model ?? DEFAULT_MODEL;
    this.effort = opts.effort ?? "high";
    this.maxTokens = opts.maxTokens ?? 16000;
    this.name = `Claude (${this.model})`;
  }

  async interpret(input: PromptInput): Promise<InterpretResult> {
    try {
      const response = await this.client.beta.messages.parse({
        model: this.model,
        max_tokens: this.maxTokens,
        // If a safety classifier declines, the API retries on a fallback model in the same call.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        thinking: { type: "adaptive" },
        output_config: { effort: this.effort, format: betaZodOutputFormat(AbilityProposal) },
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: buildUserPrompt(input) }],
      });
      if (response.stop_reason === "refusal")
        return { ok: false, code: "refused", message: "The AI declined to interpret this description. The DM can enter the ability by hand." };
      if (response.stop_reason === "max_tokens")
        return { ok: false, code: "incomplete", message: "The AI ran out of room before finishing. Try a shorter description." };
      if (!response.parsed_output)
        return { ok: false, code: "unparsed", message: "The AI's answer couldn't be read as an ability." };
      return { ok: true, proposal: response.parsed_output, source: `Claude (${response.model})` };
    } catch (error) {
      if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError)
        return { ok: false, code: "auth", message: "The server isn't signed in to the Claude API. Run `ant auth login` or set ANTHROPIC_API_KEY on the server." };
      if (error instanceof Anthropic.RateLimitError)
        return { ok: false, code: "rate-limited", message: "Too many requests to the AI right now. Try again in a minute." };
      if (error instanceof Anthropic.APIConnectionError)
        return { ok: false, code: "unavailable", message: "Couldn't reach the Claude API." };
      if (error instanceof Anthropic.APIError)
        return { ok: false, code: "api-error", message: `The Claude API returned an error (${error.status ?? "unknown"}): ${error.message}` };
      throw error;
    }
  }
}
