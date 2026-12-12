// POST { digest: PlanDigest, language?: "ro" | "en" }
// The plan is computed on the phone (deterministic). Claude turns it into a short, friendly briefing.
// Answers { headline, summary, per_member, tips, ai }; ai=false means "use your local fallback".
import { askJson, cors, json, readJson } from "../_shared/claude.ts";

type Explanation = {
  headline: string;
  summary: string;
  per_member: { name: string; line: string }[];
  tips: string[];
};

const schema = {
  type: "object",
  additionalProperties: false,
  required: ["headline", "summary", "per_member", "tips"],
  properties: {
    headline: { type: "string", description: "Max 8 words, punchy, no emojis" },
    summary: { type: "string", description: "2-3 short sentences about the squad's night from now on" },
    per_member: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "line"],
        properties: {
          name: { type: "string", description: "Exactly as in the plan" },
          line: { type: "string", description: "One sentence for this person: their next move or their highlight" },
        },
      },
    },
    tips: { type: "array", items: { type: "string" }, description: "0-3 practical tips: regroup, queues, timing" },
  },
};

const SYSTEM = `You are Festival Buddy, the AI copilot inside a festival's official app.
You receive a squad's night plan that an algorithm already computed: each member's timeline (sets with why they are there: must / nice / discovery / with the squad, when to leave, delays), breaks with suggested stops and their predicted queue, when the squad splits and where and when it regroups, clashes between a member's picks, and how many of their must-sees and nice-to-haves the plan covers.

Write the briefing like a friend who knows the festival:
- If "change" is set, open with what changed and what it means for them.
- Concrete times (HH:MM), artist, stage and place names exactly as given. Never invent or change sets, places, times or numbers.
- Name the trade-offs honestly: who splits off for a must-see, which clash the plan resolved and how, what someone skips.
- A "discovery" set was chosen because it matches that person's taste: mention it as a recommendation.
- Tips must come from the data: the regroup point and time, a stop with a short predicted queue, a "leave at" time.
- Short and warm, no emojis, no markdown. Write in the requested language.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const body = await readJson(req);
  const digest = body?.digest;
  if (!digest || typeof digest !== "object") return json({ error: "body must be { digest, language? }" }, 400);
  const language = body?.language === "en" ? "English" : "Romanian";

  const result = await askJson<Explanation>({
    system: SYSTEM,
    user: `Language: ${language}\n\nPlan:\n${JSON.stringify(digest)}`,
    schema,
    effort: "low",
    cacheable: true,
  });
  // On failure the app builds its own briefing from the plan (lib/ai.ts localExplanation).
  return json(result ? { ...result, ai: true } : { headline: "", summary: "", per_member: [], tips: [], ai: false });
});
