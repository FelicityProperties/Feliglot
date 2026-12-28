import { createPublicKey, verify, type JsonWebKey, type KeyObject } from "node:crypto";

// Visit counts for one reader: the production deployment of our team's own private site, the Vercel project
// CALLER.project_id. There is no shared secret. That site sends the short-lived token Vercel signs for its own functions
// ("Authorization: Bearer …", https://vercel.com/docs/oidc/reference) and it is checked here against Vercel's public
// keys. Anything in doubt is refused with an empty answer, before the database is touched. Tokens are never logged.
//
// Imports nothing of ours, so that `npm test` can run it as it is.

const TEAM = "mouhannad-3462s-projects";
const ISSUER = `https://oidc.vercel.com/${TEAM}`;
export const JWKS_URL = `${ISSUER}/.well-known/jwks`;
/** The claims the token must carry, each exactly as here. The IDs never change; a new team slug would change TEAM. */
export const CALLER = {
  iss: ISSUER,
  aud: `https://vercel.com/${TEAM}`,
  owner_id: "team_oI8UftoK0ROaWpJoFrHFRyL6",
  project_id: "prj_VQqXQRqCvq1P67rdbflzniW9nj1k",
  environment: "production",
} as const;

/** Clocks differ a little: how far ahead a token's start may be, in seconds. Its end gets no such leeway. */
const SKEW = 60;
const KEYS_KEPT = 10 * 60_000;
/** The keys are asked for at most this often, so that tokens with made-up key names can't make us flood Vercel. */
const KEYS_PAUSE = 30_000;

type Jwk = JsonWebKey & { kid?: string; use?: string; alg?: string };
export type FetchKeys = () => Promise<Jwk[]>;

async function fetchVercelKeys(): Promise<Jwk[]> {
  const res = await fetch(JWKS_URL, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(4000) });
  if (!res.ok) throw new Error("keys");
  const { keys } = (await res.json()) as { keys?: Jwk[] };
  return Array.isArray(keys) ? keys : [];
}

/** The part of a token as an object; throws when it isn't one. */
function part(text: string): Record<string, unknown> {
  const value: unknown = JSON.parse(Buffer.from(text, "base64url").toString("utf8"));
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("part");
  return value as Record<string, unknown>;
}

/** Whether an Authorization header is a valid token of CALLER. Never throws, never says why not. */
export function callerCheck(fetchKeys: FetchKeys = fetchVercelKeys) {
  let keys = new Map<string, KeyObject>();
  let fetchedAt = -Infinity;
  let triedAt = -Infinity;
  let fetching: Promise<void> | null = null;

  async function refresh(now: number) {
    const next = new Map<string, KeyObject>();
    for (const jwk of await fetchKeys()) {
      if (jwk.kty !== "RSA" || !jwk.kid || (jwk.use && jwk.use !== "sig") || (jwk.alg && jwk.alg !== "RS256")) continue;
      next.set(jwk.kid, createPublicKey({ key: jwk, format: "jwk" }));
    }
    keys = next;
    fetchedAt = now;
  }

  async function keyFor(kid: string, now: number) {
    const known = () => (now - fetchedAt < KEYS_KEPT ? keys.get(kid) : undefined);
    if (!known()) {
      if (!fetching && now - triedAt >= KEYS_PAUSE) {
        triedAt = now;
        fetching = refresh(now).finally(() => (fetching = null));
      }
      await fetching;
    }
    return known();
  }

  return async function isCaller(authorization: string | null | undefined, now = Date.now()): Promise<boolean> {
    try {
      const token = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(authorization ?? "")?.[1];
      if (!token || token.length > 8192) return false;
      const [head, body, signature] = token.split(".");
      const { alg, kid, crit } = part(head);
      if (alg !== "RS256" || typeof kid !== "string" || crit !== undefined) return false;
      const claims = part(body);
      for (const [name, value] of Object.entries(CALLER)) if (claims[name] !== value) return false;
      const seconds = now / 1000;
      const { exp, nbf, iat } = claims;
      if (typeof exp !== "number" || exp <= seconds) return false;
      if (typeof iat !== "number" || iat > seconds + SKEW) return false;
      if (nbf !== undefined && (typeof nbf !== "number" || nbf > seconds + SKEW)) return false;
      const key = await keyFor(kid, now);
      return key !== undefined && verify("RSA-SHA256", Buffer.from(`${head}.${body}`), key, Buffer.from(signature, "base64url"));
    } catch {
      return false;
    }
  };
}

/** Days in an answer. */
const DAYS = 30;

/**
 * One statement that only reads; $1 = how many days. As on /admin: visitors = distinct daily codes of page views. But
 * /admin has UTC days and these are Dubai's (UTC+4). A visitor's code changes at midnight UTC, 4 am in Dubai, so somebody
 * who comes both before and after 4 am counts twice in that Dubai day. "day" is there for its index; "at" decides.
 */
export const VISITS_SQL = `
WITH b AS (
  SELECT (date_trunc('day', now() AT TIME ZONE 'Asia/Dubai') - make_interval(days => $1::int - 1)) AT TIME ZONE 'Asia/Dubai' AS start
), d AS (
  SELECT to_char(at AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS day, count(DISTINCT visitor)::int AS visitors, count(*)::int AS views
  FROM fg_events
  WHERE type = 'pageview' AND at >= (SELECT start FROM b) AND day >= (SELECT (start AT TIME ZONE 'UTC')::date - 1 FROM b)
  GROUP BY 1
)
SELECT to_char(now() AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') AS today,
  (SELECT count(DISTINCT visitor)::int FROM fg_events
   WHERE type = 'pageview' AND at >= now() - interval '5 minutes' AND day >= (now() AT TIME ZONE 'UTC')::date - 1) AS now,
  (SELECT to_char(min(at) AT TIME ZONE 'Asia/Dubai', 'YYYY-MM-DD') FROM fg_events
   WHERE type = 'pageview' AND day = (SELECT min(day) FROM fg_events WHERE type = 'pageview')) AS since,
  (SELECT coalesce(json_agg(d), '[]'::json) FROM d) AS days`;

export type VisitsRow = { today: string; now: number; since: string | null; days: { day: string; visitors: number; views: number }[] };

/**
 * Taps on WhatsApp, phone and email links, which our other sites count: null = not counted here, never a zero. The app has
 * no WhatsApp button and no phone number; its one email link is the contact at the end of the privacy policy.
 */
const NOT_COUNTED = { whatsapp: null, call: null, email: null };

/** The row of VISITS_SQL as the answer; a day without page views is a zero. */
export function visitsBody(row: VisitsRow, onlyNow: boolean, at = new Date()) {
  const by = new Map(row.days.map((d) => [d.day, d]));
  const on = (day: string) => ({ visitors: by.get(day)?.visitors ?? 0, views: by.get(day)?.views ?? 0, ...NOT_COUNTED });
  const live = { at: at.toISOString(), now: row.now, today: on(row.today) };
  if (onlyNow) return live;
  const days = Array.from({ length: DAYS }, (_, i) => {
    const day = new Date(Date.parse(row.today) - (DAYS - 1 - i) * 86_400_000).toISOString().slice(0, 10);
    return { day, ...on(day) };
  });
  return { at: live.at, since: row.since, now: live.now, today: live.today, days, clicks: NOT_COUNTED };
}

const HEADERS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };
const empty = (status: number) => new Response(null, { status, headers: HEADERS });

/** The route's answer: 401 to anyone but CALLER; 503 when the counts can't be read in time. `?now=1` leaves out the days. */
export function visitsHandler(read: (days: number) => Promise<VisitsRow>, isCaller = callerCheck(), timeoutMs = 10_000) {
  return async function GET(req: Request): Promise<Response> {
    if (!(await isCaller(req.headers.get("authorization")))) return empty(401);
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const onlyNow = new URL(req.url).searchParams.get("now") === "1";
      const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), timeoutMs);
      });
      return Response.json(visitsBody(await Promise.race([read(onlyNow ? 1 : DAYS), late]), onlyNow), { headers: HEADERS });
    } catch {
      console.error("felicity-visits: the counts could not be read");
      return empty(503);
    } finally {
      clearTimeout(timer);
    }
  };
}
