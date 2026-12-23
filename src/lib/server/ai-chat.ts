// One answer from Claude for the site's AI chat (src/app/api/chat). Server only: it holds the way in to the AI service.
//
// Switched off until the owner turns it on in Vercel → Settings → Environment Variables (then redeploy), either way:
//   AI_CHAT=on            the answers go through Vercel's AI Gateway, signed with the deployment's own Vercel identity (no
//                         key to keep), and are billed to the Vercel team's AI Gateway credit;
//   ANTHROPIC_API_KEY=…   the answers come straight from Anthropic and are billed to that key's Console account.
// While it is off, the live site shows no chat button. A preview shows it, to look at, and answers with the error text.

export type ChatMessage = { role: "user" | "assistant"; content: string };

const MODEL = "claude-opus-5-5";
const TIMEOUT_MS = 50_000;

const key = () => process.env.ANTHROPIC_API_KEY?.trim() || undefined;

export const chatIsOn = () => Boolean(key()) || process.env.AI_CHAT?.trim() === "on";
export const showChat = () => chatIsOn() || process.env.VERCEL_ENV === "preview";

/**
 * The answer, or null when there is none to show (declined, cut off or the service failed: the log says which).
 * `rules` is the same for every question, so it is cached; `facts` are the figures looked up for this one.
 */
export async function askClaude(req: Request, rules: string, facts: string | null, messages: ChatMessage[]): Promise<string | null> {
  const apiKey = key();
  // Vercel hands a running function its identity in this header; `vercel env pull` writes the variable for local work.
  const identity = req.headers.get("x-vercel-oidc-token") ?? process.env.VERCEL_OIDC_TOKEN;
  if (!apiKey && !identity) {
    console.error("chat: no ANTHROPIC_API_KEY and no Vercel identity token");
    return null;
  }
  const body = {
    model: apiKey ? MODEL : "anthropic/claude-opus-5.5",
    // Room for its thinking as well; the rules keep the answers short.
    max_tokens: 4000,
    output_config: { effort: "low" },
    system: [
      { type: "text", text: rules, cache_control: { type: "ephemeral" } },
      ...(facts ? [{ type: "text", text: facts }] : []),
    ],
    messages,
    // If a safety check declines a harmless question, Anthropic answers it with another model by itself.
    ...(apiKey ? { fallbacks: "default" } : {}),
  };
  try {
    const res = await fetch(apiKey ? "https://api.anthropic.com/v1/messages" : "https://ai-gateway.vercel.sh/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "anthropic-version": "2023-06-01",
        ...(apiKey ? { "x-api-key": apiKey, "anthropic-beta": "server-side-fallback-2026-07-01" } : { authorization: `Bearer ${identity}` }),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) {
      console.error("chat: the AI service answered", res.status, (await res.text()).slice(0, 300));
      return null;
    }
    const data = (await res.json()) as { stop_reason?: string; content?: { type: string; text?: string }[] };
    const text = (data.content ?? [])
      .filter((b) => b.type === "text")
      .map((b) => b.text ?? "")
      .join("")
      .trim();
    if (data.stop_reason === "refusal" || data.stop_reason === "max_tokens" || !text) {
      console.error("chat: no usable answer,", data.stop_reason);
      return null;
    }
    return text;
  } catch (e) {
    console.error("chat: the AI service could not be reached", e instanceof Error ? e.name : e);
    return null;
  }
}
