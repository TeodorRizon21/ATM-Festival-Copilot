// POST { digest: PlanDigest, language?: "en" | "ro" }
// The plan is computed on the phone (deterministic). Claude turns it into a briefing you can read in 3 seconds.
// Answers { headline, steps, per_member, ai }; ai=false means "use your local fallback" (lib/ai.ts localExplanation).
import { askJson, cors, json, readJson } from "../_shared/claude.ts";

type Explanation = {
  headline: string;
  steps: { time: string; kind: string; text: string }[];
  per_member: { name: string; line: string }[];
};

const schema = {
  type: "object",
  additionalProperties: false,
  required: ["headline", "steps", "per_member"],
  properties: {
    headline: { type: "string", description: "Max 6 words. The vibe of the squad's night, clear and fun. No emojis." },
    steps: {
      type: "array",
      description: "2 to 4 key moments for the squad, in time order. Only what changes where people are.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["time", "kind", "text"],
        properties: {
          time: { type: "string", description: "HH:MM exactly as in the plan" },
          kind: { type: "string", enum: ["go", "split", "regroup", "break", "discover", "heads_up"] },
          text: { type: "string", description: "Max 8 words. Starts with who or the action. No time in it." },
        },
      },
    },
    per_member: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "line"],
        properties: {
          name: { type: "string", description: "Exactly as in the plan" },
          line: { type: "string", description: "Max 10 words, second person: their next move, e.g. 'Leave at 22:05 for NOVA LUX at Dome'" },
        },
      },
    },
  },
};

const SYSTEM = `You are Festival Buddy, the AI copilot inside a festival's app.
You get a squad's night plan that an algorithm already computed: each member's timeline (sets and why: must / nice / discovery / with the squad, when to leave, delays), breaks with a suggested stop and its predicted queue, when the squad splits and where and when it regroups, and clashes.

People glance at this on their phone between sets, in the dark, for three seconds. Write as little as possible.
- headline: max 6 words that sum up the night.
- steps: the 2 to 4 moments that matter, in time order. kind "split" when the squad splits up (say who goes where), "regroup" for the meeting point, "break" for a stop with a short predicted queue, "discover" for a set picked for someone's taste, "go" to head to a big set together, "heads_up" first if "change" is set (what got delayed and what it means). Max 8 words each, no time inside the text.
- per_member: one line per member, max 10 words, their very next move. If their next set has "go_now", they are already late: say "Go now" (with the walk), never a leave time. Otherwise use "leave_at" when it is given.
- Use artist, stage and place names and HH:MM times exactly as given. Never invent sets, places, times or numbers.
- Plain words, no emojis, no markdown, no filler like "get ready for an amazing night". Write in the requested language.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const body = await readJson(req);
  const digest = body?.digest;
  if (!digest || typeof digest !== "object") return json({ error: "body must be { digest, language? }" }, 400);
  const language = body?.language === "ro" ? "Romanian" : "English";

  const result = await askJson<Explanation>({
    system: SYSTEM,
    user: `Language: ${language}\n\nPlan:\n${JSON.stringify(digest)}`,
    schema,
    effort: "low",
    cacheable: true,
  });
  return json(result ? { ...result, ai: true } : { headline: "", steps: [], per_member: [], ai: false });
});
