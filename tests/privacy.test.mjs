import test from "node:test";
import assert from "node:assert/strict";
import { privatePath } from "../scripts/private-path.mjs";
test("protege a base, fotos e subpastas sem bloquear páginas do portal", () => {
  for (const path of [
    "db/x.json",
    "db/snapshots/a.bin",
    "public/members/photo.webp",
    "PUBLIC/Members/2026/x.jpg",
    "public\\members\\a.png",
    "./private/a.pdf",
  ])
    assert.ok(privatePath(path));
  for (const path of [
    "public/logo.png",
    "app/members/page.tsx",
    "lib/db.ts",
    "db-example.json",
  ])
    assert.ok(!privatePath(path));
});
