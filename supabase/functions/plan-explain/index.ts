// POST { digest: PlanDigest, language?: "ro" | "en" }
// The plan is computed on the phone (deterministic). Claude turns it into a short, friendly briefing.
import { askJson, cors, json } from "../_shared/claude.ts";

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
        properties: { name: { type: "string" }, line: { type: "string", description: "One sentence for this person" } },
      },
    },
    tips: { type: "array", items: { type: "string" }, description: "0-3 practical tips: regroup, queues, timing" },
  },
};

const SYSTEM = `You are Festival Buddy, the AI copilot inside a festival's official app.
You receive a squad's night plan that an algorithm already computed (who sees which set, when they split, where they regroup, suggested bar/toilet stops with predicted queues).
Explain it like a friend who knows the festival: short, warm, concrete times (HH:MM), stage and artist names exactly as given.
Never change the plan or invent sets, places or times. If the plan changed because of a delay, say so first.
Write in the language requested.`;

// deno-lint-ignore no-explicit-any
function fallback(digest: any): Explanation {
  const names: string[] = (digest?.members ?? []).map((m: { name: string }) => m.name);
  return {
    headline: "Your squad plan is ready",
    summary: "The plan keeps you together for the sets you all want and splits you only where your must-sees clash.",
    per_member: names.map((name) => ({ name, line: "Check your timeline below." })),
    tips: ["Meet at the regroup totem 5 minutes early."],
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const { digest, language = "ro" } = await req.json();
  const result = await askJson<Explanation>({
    system: SYSTEM,
    user: `Language: ${language === "ro" ? "Romanian" : "English"}\n\nPlan:\n${JSON.stringify(digest)}`,
    schema,
    effort: "low",
  });
  return json({ ...(result ?? fallback(digest)), ai: result !== null });
});
