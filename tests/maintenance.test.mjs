import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
for (const k of Object.keys(process.env))
  if (/^(LAIA_|NOTION_|UPSTASH|KV_|GOOGLE_|VERCEL)/.test(k))
    delete process.env[k];
const id = "a".repeat(32),
  key = "laia:portal:v1:" + id + ":state";
Object.assign(process.env, {
  VERCEL_ENV: "production",
  NOTION_MEMBERS_DATA_SOURCE_ID: id,
  KV_REST_API_URL: "https://redis.invalid",
  KV_REST_API_TOKEN: "unit",
  INSTITUTIONAL_EMAIL: "laia@dcomp.ufs.br",
  SESSION_SECRET: randomBytes(32).toString("hex"),
  GOOGLE_CLIENT_ID: "stub",
  GOOGLE_CLIENT_SECRET: "stub",
  GOOGLE_REFRESH_TOKEN: "stub",
  APP_URL: "https://dashboard.invalid",
});
const { maintain, outageNotice } = await import("../lib/portal/maintenance.ts");
const { decryptArchive } = await import("../lib/portal/vault.ts");
const day = 86400000;
test("rotina completa, repetição idempotente, alertas e recuperação após falha de envio", async (t) => {
  let raw = JSON.stringify({
    rev: 1,
    users: { root: {} },
    sessions: { sid: { user: "root" } },
    attempts: {},
    tasks: [],
    meetings: [],
    audit: [{ text: "nunca em texto puro" }],
  });
  const mails = [],
    copies = [];
  let fail = false,
    offline = false,
    commands = 120;
  function run(args) {
    if (args[0] === "INFO")
      return (
        "total_commands_processed:" +
        commands +
        "\r\ntotal_net_input_bytes:50\r\ntotal_net_output_bytes:90\r\nused_memory:4400"
      );
    if (args[0] === "SCAN")
      return [0, args[3].includes(":portal:") ? [key] : []];
    if (args[0] === "GET") {
      assert.equal(args[1], key);
      return raw;
    }
    assert.equal(args[0], "EVAL");
    assert.equal(args[3], key);
    const argv = args.slice(4);
    if (argv.length === 1) return raw.startsWith(argv[0]) ? 1 : raw;
    const [rev, old, header, l, r, v] = argv;
    if (JSON.parse(raw).rev !== rev) return 0;
    const buf = Buffer.from(raw);
    raw = old
      ? header +
        buf.subarray(old.length, old.length + l).toString() +
        v +
        buf.subarray(buf.length - r).toString()
      : v;
    return 1;
  }
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    if (url === "https://redis.invalid")
      return offline
        ? new Response(null, { status: 503 })
        : Response.json({ result: run(JSON.parse(opts.body)) });
    if (url === "https://oauth2.googleapis.com/token")
      return Response.json({ access_token: "stub" });
    assert.equal(
      url,
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
    );
    const msg = Buffer.from(JSON.parse(opts.body).raw, "base64url").toString();
    assert.match(msg, /^To: laia@dcomp\.ufs\.br$/im);
    assert.doesNotMatch(msg, /nunca em texto puro|^Cc:|^Bcc:/im);
    if (msg.includes(".laia")) {
      if (fail) return new Response(null, { status: 503 });
      const bin = msg
        .split(/Content-Disposition: attachment/i)
        .at(-1)
        .split(/\r?\n\r?\n/)[1]
        .split(/\r?\n--/)[0];
      copies.push(decryptArchive(Buffer.from(bin, "base64")));
    } else mails.push(msg);
    return Response.json({ id: "accepted" });
  });
  const now = Date.UTC(2027, 0, 27, 4);
  await maintain(true, now);
  await maintain(true, now + 600000);
  assert.equal(copies.length, 1);
  assert.equal(mails.length, 1);
  const data = JSON.parse(copies[0].entries[0][1]);
  assert.deepEqual(data.sessions, {});
  assert.equal(data.audit[0].text, "nunca em texto puro");
  assert.ok(JSON.parse(raw).sessions.sid);
  commands += 310000;
  await maintain(false, now + 7200000);
  assert.equal(mails.length, 2);
  await maintain(false, now + 14400000);
  assert.equal(mails.length, 2);
  fail = true;
  await assert.rejects(maintain(true, now + day));
  assert.equal(mails.length, 3);
  fail = false;
  await maintain(true, now + day + 7200000);
  assert.equal(copies.length, 2);
  await maintain(true, now + 8 * day);
  assert.equal(mails.length, 4);
  offline = true;
  await assert.rejects(maintain(true, now + 9 * day));
  await outageNotice();
  assert.equal(mails.length, 5);
});
