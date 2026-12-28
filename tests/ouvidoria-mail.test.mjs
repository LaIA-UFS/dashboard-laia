import test from "node:test";
import assert from "node:assert/strict";

test("Ouvidoria: Gmail recebe só o remetente institucional e os destinos autorizados", async (t) => {
  const office = "laia@dcomp.ufs.br";
  Object.assign(process.env, {
    INSTITUTIONAL_EMAIL: office,
    GOOGLE_CLIENT_ID: "stub",
    GOOGLE_CLIENT_SECRET: "stub",
    GOOGLE_REFRESH_TOKEN: "stub",
  });
  const { deliverAnonymous } = await import("../lib/portal/mail.ts");
  const headers = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url === "https://oauth2.googleapis.com/token")
      return Response.json({ access_token: "stub" });
    assert.equal(
      url,
      "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
    );
    const raw = Buffer.from(
      JSON.parse(options.body).raw,
      "base64url",
    ).toString();
    headers.push(raw.split(/\r?\n\r?\n/)[0]);
    return Response.json({ id: "stub" });
  });
  const text = "Relato\nBcc: user@example.invalid";
  await deliverAnonymous(text, "");
  await deliverAnonymous(text, "Ensino", "director@example.invalid");
  assert.equal(headers.length, 2);
  for (const header of headers) {
    assert.match(header, /^To: laia@dcomp\.ufs\.br$/im);
    assert.match(header, /^From: .*<laia@dcomp\.ufs\.br>$/im);
    assert.match(header, /^Content-Type: text\/plain/im);
    assert.doesNotMatch(header, /Reply-To:|Bcc:|user@example|X-User/i);
  }
  assert.doesNotMatch(headers[0], /^Cc:/im);
  assert.match(headers[1], /^Cc: director@example\.invalid$/im);
});
