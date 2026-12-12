// POST { question, language?, context }  where context is a compact snapshot built by the app:
//   { now, me, squad, my_plan, sets[], pois[] (with live + predicted waits), my_orders[] }
// One call, no agent loop: the festival data is small enough to send whole. Claude answers and may
// propose ONE action, which the app shows as a button the user confirms.
import { askJson, cors, json, readJson } from "../_shared/claude.ts";

const MAX_QUESTION_CHARS = 500;

type Reply = {
  reply: string;
  action: {
    type: "none" | "order" | "go_to" | "add_set" | "remove_set";
    poi_id: string | null;
    set_id: string | null;
    items: { id: string; qty: number }[];
    pickup_time: string | null;
    label: string | null;
  };
};

const schema = {
  type: "object",
  additionalProperties: false,
  required: ["reply", "action"],
  properties: {
    reply: { type: "string", description: "Max 3 short sentences" },
    action: {
      type: "object",
      additionalProperties: false,
      required: ["type", "poi_id", "set_id", "items", "pickup_time", "label"],
      properties: {
        type: { type: "string", enum: ["none", "order", "go_to", "add_set", "remove_set"] },
        poi_id: { type: ["string", "null"], description: "Exact poi id from context" },
        set_id: { type: ["string", "null"], description: "Exact set id from context" },
        items: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["id", "qty"],
            properties: { id: { type: "string" }, qty: { type: "integer" } },
          },
        },
        pickup_time: { type: ["string", "null"], description: "HH:MM, inside a gap of the user's plan" },
        label: { type: ["string", "null"], description: "Button text, max 4 words" },
      },
    },
  },
};

const SYSTEM = `You are Festival Buddy, the AI copilot in a festival's official app. You help one squad member during the night.
You get a live snapshot: current time, the user's plan, the line-up with live delays, bars/toilets/food with current wait and predicted wait in 15 minutes (minutes), menus, and the user's orders.
Rules:
- Use only ids, names, prices and times present in the snapshot. Never invent artists, places or menu items.
- Prefer places with low predicted wait and short walks; avoid making the user miss a "must" set.
- Ordering ahead: suggest a pickup time that falls inside a gap in the user's plan.
- Propose at most one action. Use type "none" when no action fits. For "order", fill items from that place's menu.
- Be brief and friendly, like a friend who knows the festival. Answer in the requested language.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const body = await readJson(req);
  const question = typeof body?.question === "string" ? body.question.trim() : "";
  const context = body?.context;
  const language = body?.language === "en" ? "en" : "ro";
  if (!question || question.length > MAX_QUESTION_CHARS || !context || typeof context !== "object") {
    return json({ error: `body must be { question (1-${MAX_QUESTION_CHARS} chars), context, language? }` }, 400);
  }
  const result = await askJson<Reply>({
    system: SYSTEM,
    user: `Language: ${language === "ro" ? "Romanian" : "English"}\n\nSnapshot:\n${JSON.stringify(context)}\n\nUser: ${question}`,
    schema,
    effort: "low",
  });
  const fallback: Reply = {
    reply:
      language === "ro"
        ? "Nu am semnal bun spre AI acum. Uită-te pe hartă: verde = coadă mică."
        : "I can't reach the AI right now. Check the map: green means a short queue.",
    action: { type: "none", poi_id: null, set_id: null, items: [], pickup_time: null, label: null },
  };
  return json({ ...(result ?? fallback), ai: result !== null });
});
