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

export type ContentPart = { readonly type: "text"; readonly text: string } | { readonly type: "image_url"; readonly image_url: { readonly url: string } };
export type ChatMessage = { readonly role: "system" | "user" | "assistant"; readonly content: string | ReadonlyArray<ContentPart> };

/** Asks for JSON matching `schema` and returns it parsed. Tests pass their own. */
export type AskJson = (request: { messages: ReadonlyArray<ChatMessage>; schema: object; maxTokens?: number; timeoutSeconds?: number }) => Effect.Effect<unknown, AiFailed>;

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

// What the model said, cut short, for the log when its answer can't be read.
function rawOf(output: unknown): { text: string; finish: unknown } {
  const o = output as { response?: unknown; choices?: { finish_reason?: unknown; message?: { content?: unknown; reasoning_content?: unknown } }[] } | null;
  const choice = o?.choices?.[0];
  const raw = o?.response ?? choice?.message?.content ?? choice?.message?.reasoning_content ?? output;
  return { text: (typeof raw === "string" ? raw : JSON.stringify(raw) ?? "").slice(0, 300), finish: choice?.finish_reason ?? null };
}

const askOnce = (ai: AiBinding, messages: ReadonlyArray<ChatMessage>, schema: object, maxTokens: number, timeoutSeconds: number) =>
  Effect.gen(function* () {
    const output = yield* Effect.tryPromise({
      try: () =>
        ai.run(RECIPE_MODEL, {
          messages,
          max_tokens: maxTokens,
          temperature: 0.1,
          response_format: { type: "json_schema", json_schema: schema },
          // Gemma 4 thinks first by default: slow, and it can spend the whole
          // token budget before the JSON. Filling a form doesn't need it.
          chat_template_kwargs: { enable_thinking: false },
        }),
      catch: (cause) => new AiFailed({ reason: "unavailable", cause }),
    });
    return yield* Effect.try({ try: () => answerOf(output), catch: (cause) => new AiFailed({ reason: "bad_answer", cause: { error: String(cause), ...rawOf(output) } }) });
  }).pipe(
    // Most answers take 1–3 s, but one took 81 s and held up every phrase
    // queued behind it. Give up and ask again (the retry below) instead.
    // Reading photos takes longer, so callers can allow more.
    Effect.timeoutOrElse({ duration: `${timeoutSeconds} seconds`, orElse: () => Effect.fail(new AiFailed({ reason: "bad_answer", cause: `timed out after ${timeoutSeconds} s` })) }),
  );

/** One retry when the answer isn't JSON; the model rarely does that twice in a row. */
export const askWorkersAi: AskJson = ({ messages, schema, maxTokens = 2048, timeoutSeconds = 12 }) =>
  Effect.gen(function* () {
    const ai = (env as unknown as { AI?: AiBinding }).AI;
    if (!ai) return yield* Effect.fail(new AiFailed({ reason: "unavailable" }));
    return yield* askOnce(ai, messages, schema, maxTokens, timeoutSeconds).pipe(
      Effect.catchIf(
        (e) => e.reason === "bad_answer",
        (e) => Effect.logWarning("AI bad answer, retrying", e.cause).pipe(Effect.andThen(askOnce(ai, messages, schema, maxTokens, timeoutSeconds))),
      ),
    );
  });
