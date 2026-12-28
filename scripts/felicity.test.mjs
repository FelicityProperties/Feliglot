// npm test: who may read /api/felicity-visits and what it says. Tokens are signed here with a throwaway key that stands
// in for Vercel's, and the database row is handed in. Needs a Node that runs TypeScript as it is (22.18 or newer).
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { test } from "node:test";
import { CALLER, callerCheck, visitsBody, visitsHandler, VISITS_SQL } from "../src/lib/server/felicity.ts";

const vercel = generateKeyPairSync("rsa", { modulusLength: 2048 });
const stranger = generateKeyPairSync("rsa", { modulusLength: 2048 });
const JWKS = [{ ...vercel.publicKey.export({ format: "jwk" }), kid: "k1", use: "sig", alg: "RS256" }];

const b64 = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
const seconds = () => Math.floor(Date.now() / 1000);
function token(claims = {}, { key = vercel.privateKey, head = {} } = {}) {
  const now = seconds();
  const text = `${b64({ typ: "JWT", alg: "RS256", kid: "k1", ...head })}.${b64({ ...CALLER, iat: now, nbf: now, exp: now + 7200, ...claims })}`;
  return `${text}.${sign("RSA-SHA256", Buffer.from(text), key).toString("base64url")}`;
}

/** Taps are not counted on this site: null, never 0. */
const NONE = { whatsapp: null, call: null, email: null };

const ROW = {
  today: "2026-03-01",
  now: 2,
  since: "2025-12-31",
  days: [
    { day: "2026-03-01", visitors: 3, views: 5 },
    { day: "2026-02-27", visitors: 1, views: 4 },
  ],
};

async function ask(authorization, { read = async () => ROW, fetchKeys = async () => JWKS, query = "", timeoutMs } = {}) {
  const reads = [];
  const GET = visitsHandler((days) => (reads.push(days), read()), callerCheck(fetchKeys), timeoutMs);
  const res = await GET(new Request(`https://example.test/api/felicity-visits${query}`, { headers: authorization ? { authorization } : {} }));
  return { status: res.status, text: await res.text(), headers: res.headers, reads };
}
async function refused(authorization, options) {
  const r = await ask(authorization, options);
  assert.deepEqual([r.status, r.text, r.reads], [401, "", []]);
  assert.equal(r.headers.get("cache-control"), "private, no-store");
}

test("the private site gets now, today and thirty days, with zeros for quiet days", async () => {
  const r = await ask(`Bearer ${token()}`);
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "private, no-store");
  assert.match(r.headers.get("x-robots-tag"), /noindex/);
  assert.deepEqual(r.reads, [30]);
  const body = JSON.parse(r.text);
  assert.deepEqual(Object.keys(body), ["at", "since", "now", "today", "days", "clicks"]);
  assert.deepEqual([body.since, body.now, body.today], ["2025-12-31", 2, { visitors: 3, views: 5, ...NONE }]);
  assert.deepEqual(body.clicks, NONE);
  assert.equal(body.days.length, 30);
  assert.deepEqual(body.days[0], { day: "2026-01-31", visitors: 0, views: 0, ...NONE });
  assert.deepEqual(body.days.slice(-3), [
    { day: "2026-02-27", visitors: 1, views: 4, ...NONE },
    { day: "2026-02-28", visitors: 0, views: 0, ...NONE },
    { day: "2026-03-01", visitors: 3, views: 5, ...NONE },
  ]);
  assert.equal(visitsBody({ today: "2026-03-01", now: 0, since: null, days: [] }, false).since, null);
});

test("?now=1 reads and says only now and today", async () => {
  const r = await ask(`Bearer ${token()}`, { query: "?now=1" });
  assert.deepEqual(r.reads, [1]);
  assert.deepEqual(Object.keys(JSON.parse(r.text)), ["at", "now", "today"]);
});

for (const [name, claims] of Object.entries({
  "another project": { project_id: "prj_other" },
  "another team": { owner_id: "team_other" },
  "a preview deployment": { environment: "preview" },
  "another issuer": { iss: "https://oidc.vercel.com" },
  "another audience": { aud: "https://vercel.com/other" },
  "a list of audiences": { aud: [CALLER.aud] },
  "an expired token": { exp: seconds() - 1 },
  "a token without an end": { exp: undefined },
  "a token from the future": { nbf: seconds() + 3600 },
}))
  test(`refused: ${name}`, () => refused(`Bearer ${token(claims)}`));

test("refused: no token, or not a bearer token", async () => {
  for (const value of [undefined, "Bearer x", `Basic ${token()}`, token(), `Bearer ${token()} x`]) await refused(value);
});

test("refused: a bad signature", async () => {
  await refused(`Bearer ${token({}, { key: stranger.privateKey })}`);
  await refused(`Bearer ${token({}, { head: { alg: "none" } })}`);
  await refused(`Bearer ${token({}, { head: { alg: "HS256" } })}`);
  await refused(`Bearer ${token({}, { head: { kid: "unknown" } })}`);
});

test("refused when Vercel's keys can't be fetched", () => refused(`Bearer ${token()}`, { fetchKeys: async () => Promise.reject(new Error("down")) }));

test("the keys are kept, and made-up key names don't fetch them again and again", async () => {
  let fetches = 0;
  const isCaller = callerCheck(async () => (fetches++, JWKS));
  assert.deepEqual(await Promise.all([isCaller(`Bearer ${token()}`), isCaller(`Bearer ${token()}`)]), [true, true]);
  for (let i = 0; i < 5; i++) assert.equal(await isCaller(`Bearer ${token({}, { head: { kid: "unknown" } })}`), false);
  assert.equal(fetches, 1);
});

test("a database that fails or hangs gives an empty 503, and the reason is not logged", async (t) => {
  const logged = t.mock.method(console, "error", () => {});
  for (const read of [async () => Promise.reject(new Error("postgres://user:secret@host")), () => new Promise(() => {})]) {
    const r = await ask(`Bearer ${token()}`, { read, timeoutMs: 20 });
    assert.deepEqual([r.status, r.text], [503, ""]);
  }
  assert.ok(!JSON.stringify(logged.mock.calls.map((c) => c.arguments)).includes("secret"));
});

test("the query only reads, and only counts", () => {
  assert.doesNotMatch(VISITS_SQL, /insert|update|delete|create|alter|fg_users|fg_salts|country|path/i);
});
