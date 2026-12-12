// Shared Claude helper for Edge Functions. The API key lives only in Supabase secrets.
import Anthropic from "npm:@anthropic-ai/sdk@^1.20.0"; // pinned: a new major on cold start must not change the demo

export const MODEL = "claude-opus-5-5";
// High-volume, simple jobs (aftermovie frame tagging): ~40x cheaper per token than Opus.
export const CHEAP_MODEL = "claude-haiku-5-5";

/** Filled in by askJson when the caller wants to see what a call cost (tokens, model, cache hit). */
export type CallMeta = { model?: string; input_tokens?: number; output_tokens?: number; cached?: boolean; ms?: number };

const client = new Anthropic({ apiKey: Deno.env.get("ANTHROPIC_API_KEY") });

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

export function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, "Content-Type": "application/json" },
  });
}

const MAX_BODY_BYTES = 200_000;

/** Parses a JSON object body; returns null for anything else (the caller answers 400). */
export async function readJson(req: Request, maxBytes = MAX_BODY_BYTES): Promise<Record<string, unknown> | null> {
  try {
    const text = await req.text();
    if (!text || text.length > maxBytes) return null;
    const body = JSON.parse(text);
    return body && typeof body === "object" && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}

// ---------- cache + in-flight dedupe ----------
// Every phone of a squad sends the same plan digest at the same moment (the plan is deterministic).
// Identical requests share one Claude call; recent answers are served from memory for CACHE_TTL_MS.
const CACHE_TTL_MS = 10 * 60_000;
const CACHE_MAX = 200;
const cache = new Map<string, { at: number; value: unknown }>();
const inflight = new Map<string, Promise<unknown>>();

async function sha256(text: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * One Claude call that must answer with JSON matching `schema`.
 * Returns null on refusal, truncation, timeout or any error, so callers always have a fallback path.
 */
/** A base64 image sent before the text (e.g. an aftermovie contact sheet). */
export type ImageInput = { media_type: "image/jpeg" | "image/png" | "image/webp"; data: string };

export async function askJson<T>(opts: {
  system: string;
  user: string;
  images?: ImageInput[];
  model?: string;
  meta?: CallMeta;
  schema: Record<string, unknown>;
  effort?: "low" | "medium" | "high";
  maxTokens?: number;
  timeoutMs?: number;
  cacheable?: boolean;
}): Promise<T | null> {
  const imageKey = (opts.images ?? []).map((i) => i.data).join("|");
  const key = opts.cacheable ? await sha256(`${opts.model ?? MODEL}\n${opts.system}\n${opts.user}\n${imageKey}`) : null;
  if (key) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
      if (opts.meta) Object.assign(opts.meta, { model: opts.model ?? MODEL, cached: true });
      return hit.value as T;
    }
    const pending = inflight.get(key);
    if (pending) return (await pending) as T | null;
  }

  const run = callClaude<T>(opts);
  if (!key) return run;
  inflight.set(key, run);
  try {
    const value = await run;
    if (value !== null) {
      cache.set(key, { at: Date.now(), value });
      if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
    }
    return value;
  } finally {
    inflight.delete(key);
  }
}

async function callClaude<T>(opts: {
  system: string;
  user: string;
  images?: ImageInput[];
  model?: string;
  meta?: CallMeta;
  schema: Record<string, unknown>;
  effort?: "low" | "medium" | "high";
  maxTokens?: number;
  timeoutMs?: number;
}): Promise<T | null> {
  const started = Date.now();
  try {
    // deno-lint-ignore no-explicit-any
    const model = opts.model ?? MODEL;
    const params: any = {
      model,
      max_tokens: opts.maxTokens ?? 8000,
      output_config: {
        effort: opts.effort ?? "low",
        format: { type: "json_schema", schema: opts.schema },
      },
      system: opts.system,
      messages: [{
        role: "user",
        content: opts.images?.length
          ? [
            ...opts.images.map((i) => ({ type: "image", source: { type: "base64", media_type: i.media_type, data: i.data } })),
            { type: "text", text: opts.user },
          ]
          : opts.user,
      }],
    };
    if (!model.includes("haiku")) {
      // if a safety classifier declines, Anthropic re-runs the request on its recommended fallback model
      // (Haiku 5.5 has no server-side fallback: a refusal there returns null and the caller's fallback runs)
      params.betas = ["server-side-fallback-2026-07-01"];
      params.fallbacks = "default";
    }
    const res = await client.beta.messages.create(params, { timeout: opts.timeoutMs ?? 25_000, maxRetries: 1 });
    console.log(`claude ${model} ${res.stop_reason} in ${Date.now() - started} ms, ${res.usage?.input_tokens} in / ${res.usage?.output_tokens} out`);
    if (opts.meta) {
      Object.assign(opts.meta, {
        model: res.model ?? model, input_tokens: res.usage?.input_tokens, output_tokens: res.usage?.output_tokens,
        cached: false, ms: Date.now() - started,
      });
    }
    if (res.stop_reason === "refusal" || res.stop_reason === "max_tokens") return null;
    const text = res.content.find((b: { type: string }) => b.type === "text") as { text: string } | undefined;
    return text ? (JSON.parse(text.text) as T) : null;
  } catch (e) {
    console.error(`claude error after ${Date.now() - started} ms`, e);
    return null;
  }
}
