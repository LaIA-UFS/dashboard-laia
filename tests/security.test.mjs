import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { verifyOrigin, readJson, readForm } from "../lib/portal/request.ts";
import config from "../next.config.mjs";

const origin = "https://portal.example";
const post = (body, headers = {}) =>
  new Request(origin + "/api", {
    method: "POST",
    body,
    headers: { origin, ...headers },
  });
test("origem exata e exceção restrita à navegação de formulário local", () => {
  verifyOrigin(post(""));
  for (const value of [
    "null",
    "",
    "http://portal.example",
    "https://other.example",
    "malformed",
  ])
    assert.throws(() => verifyOrigin(post("", { origin: value })), {
      status: 403,
    });
  assert.throws(
    () => verifyOrigin(post("", { "sec-fetch-site": "cross-site" })),
    { status: 403 },
  );
  const form = post("", {
    origin: "null",
    "sec-fetch-site": "same-origin",
    "sec-fetch-mode": "navigate",
  });
  assert.throws(() => verifyOrigin(form), { status: 403 });
  verifyOrigin(form, true);
});
test("limites por bytes, formato e leitura de anexos", async () => {
  const json = { "content-type": "application/json" };
  assert.deepEqual(await readJson(post('{"ok":true}', json)), { ok: true });
  for (const value of ["null", "[1]", "{"])
    await assert.rejects(readJson(post(value, json)), { status: 400 });
  await assert.rejects(readJson(post("{}")), { status: 415 });
  for (const h of [json, { ...json, "content-length": "2" }])
    await assert.rejects(
      readJson(post(JSON.stringify({ text: "á".repeat(2048) }), h)),
      { status: 413 },
    );
  const form = new FormData();
  form.append("files", new File(["abc"], "test.pdf"));
  assert.equal((await readForm(post(form), 1024)).get("files").size, 3);
  await assert.rejects(readForm(post(form), 10), { status: 413 });
});
test("cabeçalhos de produção limitam incorporação e acesso ao dispositivo", async () => {
  const previous = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "production";
    const headers = new Map(
      (await config.headers())[0].headers.map((x) => [x.key, x.value]),
    );
    assert.match(
      headers.get("Content-Security-Policy"),
      /frame-ancestors 'self'/,
    );
    assert.equal(headers.get("X-Content-Type-Options"), "nosniff");
    assert.equal(headers.get("X-Frame-Options"), "SAMEORIGIN");
    assert.match(headers.get("Permissions-Policy"), /microphone=\(\)/);
    assert.match(headers.get("Strict-Transport-Security"), /max-age=31536000/);
    assert.equal(headers.get("Referrer-Policy"), "no-referrer");
  } finally {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  }
});
test("PWA mantém apenas recursos públicos offline e não mostra conteúdo privado no push", async () => {
  const handlers = {},
    cached = [];
  let shown, done;
  const self = {
    location: { origin },
    addEventListener: (name, f) => (handlers[name] = f),
    skipWaiting() {},
    clients: { matchAll: async () => [] },
    registration: {
      showNotification: async (_, options) => {
        shown = options;
      },
    },
  };
  const caches = {
    open: async () => ({ addAll: (entries) => cached.push(...entries) }),
    match: (key) => key,
  };
  vm.runInNewContext(readFileSync("public/sw.js", "utf8"), {
    self,
    caches,
    URL,
    fetch: async () => {
      throw Error();
    },
  });
  const waitUntil = (p) => {
    done = p;
  };
  handlers.install({ waitUntil });
  await done;
  assert.deepEqual(cached, ["/offline.html", "/laia-192.png"]);
  handlers.fetch({
    request: { url: origin + "/mensagens", method: "GET", mode: "navigate" },
    respondWith: waitUntil,
  });
  assert.equal(await done, "/offline.html");
  handlers.fetch({
    request: { url: origin + "/api/portal", method: "GET", mode: "cors" },
    respondWith: () => assert.fail(),
  });
  handlers.push({
    data: {
      json: () => ({ body: "Privado", subject: "Privado", path: "/mensagens" }),
    },
    waitUntil,
  });
  await done;
  assert.ok(!JSON.stringify(shown).includes("Privado"));
});

import { fileTicket, verifyTicket } from "../lib/portal/download.ts";
import { randomBytes } from "node:crypto";
test("download assinado por sessão, arquivo, modalidade e validade", () => {
  const prev = process.env.SESSION_SECRET;
  try {
    process.env.SESSION_SECRET = randomBytes(32).toString("hex");
    const now = Date.now(),
      query = fileTicket("session", "doc", true, now);
    verifyTicket("session", query, now + 59999);
    assert.throws(() => verifyTicket("session", query, now + 60000));
    assert.throws(() => verifyTicket("other", query, now));
    for (const key of ["file", "expires", "download", "signature"]) {
      const modified = new URLSearchParams(query);
      modified.delete(key);
      if (key === "file") modified.set(key, "other");
      assert.throws(() => verifyTicket("session", modified, now));
    }
  } finally {
    if (prev === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prev;
  }
});
