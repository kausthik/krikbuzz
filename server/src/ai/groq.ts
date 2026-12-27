import "../env.js";

const URL = "https://api.groq.com/openai/v1/chat/completions";

/** When each model may be called again, after it said its quota is used up. */
const pausedUntil = new Map<string, number>();

/**
 * One LLM answer that must be a JSON object. GROQ_MODEL can list several models, separated by commas:
 * each has its own free quota, so when one runs out the next is tried. Returns null on any problem
 * (no key, timeout, no quota left, bad output), so every caller has to have a fallback.
 */
export async function askGroq(system: string, user: string, timeoutMs: number, maxTokens = 800): Promise<unknown> {
  const { GROQ_API_KEY: key, GROQ_MODEL } = process.env;
  if (!key || !GROQ_MODEL) return null;
  const signal = AbortSignal.timeout(timeoutMs); // for all models together
  for (const model of GROQ_MODEL.split(",").map((name) => name.trim()).filter(Boolean)) {
    if (Date.now() < (pausedUntil.get(model) ?? 0)) continue;
    try {
      const res = await fetch(URL, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
        body: JSON.stringify({
          model,
          temperature: 0.2,
          max_completion_tokens: maxTokens,
          response_format: { type: "json_object" },
          messages: [{ role: "system", content: system }, { role: "user", content: user }],
        }),
        signal,
      });
      if (res.status === 429) {
        // Out of quota: leave this model alone for as long as Groq asks
        pausedUntil.set(model, Date.now() + (Number(res.headers.get("retry-after")) || 30) * 1000);
      }
      if (!res.ok) throw new Error(`status ${res.status}`);
      const data = (await res.json()) as { choices: { message: { content: string } }[] };
      return JSON.parse(data.choices[0]!.message.content);
    } catch (err) {
      console.warn(`Groq call to ${model} failed:`, err instanceof Error ? err.message : err);
      if (signal.aborted) return null;
    }
  }
  return null;
}
