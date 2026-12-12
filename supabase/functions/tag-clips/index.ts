// POST { sheet: base64 JPEG (4x2 contact sheet of one clip), times: number[], duration?: number, fps?: number, model?: "haiku" | "opus" }
// Haiku by default: at festival scale (tens of thousands of aftermovies) Opus would cost ~40x more per clip.
// "opus" exists for quality comparisons; production: decide the model server-side only.
// The aftermovie's "editor's eye": Claude looks at one clip's contact sheet and tags each frame, so the director
// (aftermovie/director.py, deterministic) knows where the faces, pyro and wide shots are. Called only by the
// aftermovie pipeline when someone runs it, never on a timer. Answers { frames, best_frame, light, summary, ai };
// ai=false means "use the heuristic scores only".
import { askJson, CHEAP_MODEL, cors, json, MODEL, readJson } from "../_shared/claude.ts";
import type { CallMeta } from "../_shared/claude.ts";

const TAGS = [
  "pyro", "fireworks", "confetti", "sparks", "lasers", "smoke", "light_show",
  "crowd", "hands_up", "phone_lights", "group_faces", "selfie", "dancing", "singing_along",
  "stage_wide", "stage_closeup", "screen_closeup", "wide", "arrival", "sky", "indoor_party", "food",
] as const;

type Tagging = {
  frames: {
    index: number;
    tags: string[];
    highlight: number;
    energy: number;
    faces: number;
    usable: boolean;
    issue: "none" | "blurry" | "too_dark" | "overexposed" | "blocked" | "shaky";
  }[];
  best_frame: number;
  light: "daylight" | "sunset" | "night" | "indoor";
  summary: string;
};

const schema = {
  type: "object",
  additionalProperties: false,
  required: ["frames", "best_frame", "light", "summary"],
  properties: {
    frames: {
      type: "array",
      description: "One entry per numbered frame on the sheet, in order",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["index", "tags", "highlight", "energy", "faces", "usable", "issue"],
        properties: {
          index: { type: "integer", description: "The frame number printed on the tile (1-based)" },
          tags: { type: "array", items: { type: "string", enum: TAGS }, description: "Everything clearly visible, 1-6 tags" },
          highlight: { type: "integer", description: "0-10: how good this moment is as an aftermovie shot (wow factor, composition)" },
          energy: { type: "integer", description: "0-10: how hype it feels (pyro, jumping crowd, big light cues = high; calm, empty = low)" },
          faces: { type: "integer", description: "0-10: how much the frame is about the friends filming (big happy faces, a group selfie = 10; faces in the distance = 1; none = 0)" },
          usable: { type: "boolean", description: "false if a viewer couldn't tell what's happening" },
          issue: { type: "string", enum: ["none", "blurry", "too_dark", "overexposed", "blocked", "shaky"] },
        },
      },
    },
    best_frame: { type: "integer", description: "Frame number of the single best aftermovie moment" },
    light: { type: "string", enum: ["daylight", "sunset", "night", "indoor"] },
    summary: { type: "string", description: "Max 12 words, what the clip shows, no names" },
  },
};

const SYSTEM = `You are the editor's eye for an automatic festival aftermovie (vertical 9:16, cut on the beat).
You get one clip as a contact sheet: numbered frames in time order, each labelled "<number>  <seconds>s".
For every frame, tag what is clearly visible and score it, so a separate program can pick the best moments.

- Judge each frame as a shot in a 30-second hype video: pyro, confetti, big light cues, a jumping crowd and friends' happy faces are gold; blurry, black or blocked frames are not.
- "faces" is about the people filming and their friends, not performers on stage or on screens.
- Describe only what you see. Never identify or name any person, performer, artist, festival, venue or brand, even if you think you recognise them or text is readable.
- Stay consistent: the same kind of moment gets the same scores across clips.`;

const MAX_SHEET_CHARS = 300_000; // ~220 KB JPEG; sheets are ~100 KB

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const body = await readJson(req, MAX_SHEET_CHARS + 10_000);
  const sheet = body?.sheet;
  const times = body?.times;
  if (typeof sheet !== "string" || sheet.length > MAX_SHEET_CHARS || !Array.isArray(times) || times.length === 0 || times.length > 16) {
    return json({ error: "body must be { sheet: base64 JPEG, times: number[] (1-16) }" }, 400);
  }
  const meta = [
    `Frames: ${times.length}, at ${times.map((t) => `${Number(t).toFixed(1)}s`).join(", ")}.`,
    typeof body?.duration === "number" ? `Clip length: ${body.duration.toFixed(1)} s.` : "",
    typeof body?.fps === "number" ? `Frame rate: ${Math.round(body.fps)} fps.` : "",
  ].filter(Boolean).join(" ");

  const model = body?.model === "opus" ? MODEL : CHEAP_MODEL;
  const usage: CallMeta = {};
  const result = await askJson<Tagging>({
    model,
    meta: usage,
    system: SYSTEM,
    images: [{ media_type: "image/jpeg", data: sheet }],
    user: `${meta}\nTag every frame.`,
    schema,
    effort: "low",
    maxTokens: 6000,
    timeoutMs: 60_000,
    cacheable: true,
  });
  // No AI answer: the director falls back to its own signals (sharpness, light, motion, faces, loudness).
  return json(result
    ? { ...result, ai: true, usage }
    : { frames: [], best_frame: 0, light: "night", summary: "", ai: false, usage });
});
