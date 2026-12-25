import "../env.js";

const URL = "https://api.groq.com/openai/v1/chat/completions";

let pausedUntil = 0;

/**
 * One Groq call that must return a JSON object. Returns null on any problem (no key, timeout,
 * rate limit, bad output), so every caller has to have a fallback.
 */
export async function askGroq(system: string, user: string, timeoutMs: number): Promise<unknown> {
  const { GROQ_API_KEY: key, GROQ_MODEL: model } = process.env;
  if (!key || !model || Date.now() < pausedUntil) return null;
  try {
    const res = await fetch(URL, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_completion_tokens: 800,
        response_format: { type: "json_object" },
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.status === 429) {
      // Out of quota: stop calling for as long as Groq asks
      pausedUntil = Date.now() + (Number(res.headers.get("retry-after")) || 30) * 1000;
    }
    if (!res.ok) throw new Error(`status ${res.status}`);
    const data = (await res.json()) as { choices: { message: { content: string } }[] };
    return JSON.parse(data.choices[0]!.message.content);
  } catch (err) {
    console.warn("Groq call failed, using the fallback:", err instanceof Error ? err.message : err);
    return null;
  }
}
