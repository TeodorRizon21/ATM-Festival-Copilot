// Shared Claude helper for Edge Functions. The API key lives only in Supabase secrets.
import Anthropic from "npm:@anthropic-ai/sdk";

export const MODEL = "claude-opus-5-5";

const client = new Anthropic({ apiKey: Deno.env.get("ANTHROPIC_API_KEY") });

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

/**
 * One Claude call that must answer with JSON matching `schema`.
 * Returns null on refusal, timeout or any error, so callers always have a fallback path.
 */
export async function askJson<T>(opts: {
  system: string;
  user: string;
  schema: Record<string, unknown>;
  effort?: "low" | "medium" | "high";
  maxTokens?: number;
  timeoutMs?: number;
}): Promise<T | null> {
  try {
    // deno-lint-ignore no-explicit-any
    const params: any = {
      model: MODEL,
      max_tokens: opts.maxTokens ?? 4000,
      // if a safety classifier declines, Anthropic re-runs the request on its recommended fallback model
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: {
        effort: opts.effort ?? "low",
        format: { type: "json_schema", schema: opts.schema },
      },
      system: opts.system,
      messages: [{ role: "user", content: opts.user }],
    };
    const res = await client.beta.messages.create(params, { timeout: opts.timeoutMs ?? 25_000, maxRetries: 1 });
    if (res.stop_reason === "refusal") return null;
    const text = res.content.find((b: { type: string }) => b.type === "text") as { text: string } | undefined;
    return text ? (JSON.parse(text.text) as T) : null;
  } catch (e) {
    console.error("claude error", e);
    return null;
  }
}
