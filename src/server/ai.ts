import { env } from "cloudflare:workers";
import { Data, Effect } from "effect";

// Cloudflare Workers AI, through the `AI` binding in wrangler.jsonc. Billed to
// the Cloudflare account; no API key. Local dev reaches the real service too,
// so `pnpm dev` needs a Cloudflare login (or CLOUDFLARE_API_TOKEN) to use it.

/**
 * The model for turning speech into the recipe form (and, later, reading a
 * recipe from a photo: it has vision). Swap it here. If parsing is rough, try
 * "@cf/deepseek-ai/deepseek-v4.1-flash-1017".
 */
export const RECIPE_MODEL = "@cf/google/gemma-4-26b-a4b-it";

export class AiFailed extends Data.TaggedError("AiFailed")<{ readonly reason: "unavailable" | "bad_answer"; readonly cause?: unknown }> {}

export type ChatMessage = { readonly role: "system" | "user" | "assistant"; readonly content: string };

/** Asks for JSON matching `schema` and returns it parsed. Tests pass their own. */
export type AskJson = (request: { messages: ReadonlyArray<ChatMessage>; schema: object; maxTokens?: number }) => Effect.Effect<unknown, AiFailed>;

interface AiBinding {
  run(model: string, inputs: Record<string, unknown>): Promise<unknown>;
}

// Chat models answer { response }, which is a string or (in JSON mode) already
// an object; OpenAI-style ones answer { choices: [{ message: { content } }] }.
export function answerOf(output: unknown): unknown {
  const o = output as { response?: unknown; choices?: { message?: { content?: unknown } }[] } | null;
  const raw = o?.response ?? o?.choices?.[0]?.message?.content ?? output;
  if (typeof raw !== "string") return raw;
  const text = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(text);
  } catch {
    // Some models add a sentence around the JSON.
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(text.slice(start, end + 1));
    throw new Error("No JSON in the answer");
  }
}

export const askWorkersAi: AskJson = ({ messages, schema, maxTokens = 2048 }) =>
  Effect.gen(function* () {
    const ai = (env as unknown as { AI?: AiBinding }).AI;
    if (!ai) return yield* Effect.fail(new AiFailed({ reason: "unavailable" }));
    const output = yield* Effect.tryPromise({
      try: () =>
        ai.run(RECIPE_MODEL, {
          messages,
          max_tokens: maxTokens,
          temperature: 0.1,
          response_format: { type: "json_schema", json_schema: schema },
        }),
      catch: (cause) => new AiFailed({ reason: "unavailable", cause }),
    });
    return yield* Effect.try({ try: () => answerOf(output), catch: (cause) => new AiFailed({ reason: "bad_answer", cause }) });
  });
