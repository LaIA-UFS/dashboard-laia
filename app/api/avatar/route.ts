import { privateAvatar } from "@/lib/notion/avatar";
import { getSession } from "@/lib/auth/session";
import { readValue } from "@/lib/portal/store";
import { readFile } from "node:fs/promises";
import path from "node:path";

export async function GET(request: Request) {
  const session = await getSession();
  const query = new URL(request.url).searchParams;
  const id = query.get("id");
  const missing = () =>
    new Response(null, {
      status: 404,
      headers: { "Cache-Control": "private, no-store" },
    });
  if (!session || session.trial || !id || !/^[a-f0-9]{32}$/.test(id))
    return missing();
  const { user, state } = session;
  const member = Object.values(state.users).find(
    (p) => p.id.replaceAll("-", "").toLowerCase() === id,
  );
  if (
    !member ||
    (user.role !== "EXECUTIVE" &&
      user.id !== member.id &&
      !(
        query.get("size") === "thumbnail" &&
        state.messages.some(
          (m) => m.sender === member.id && Object.hasOwn(m.recipients, user.id),
        )
      ) &&
      !(
        user.role === "DIRECTOR" &&
        member.teams.some((t) => user.teams.includes(t))
      ))
  )
    return missing();
  const name =
    id + (query.get("size") === "profile" ? "-profile.webp" : "-thumb.webp");
  const encoded = await readValue("avatar:" + name);
  const local = encoded
    ? Buffer.from(encoded, "base64")
    : process.env.VERCEL
      ? null
      : await readFile(
          path.join(process.cwd(), "private", "photos", name),
        ).catch(() => null);
  const bytes =
    local ?? (await privateAvatar(id, query.get("size") === "profile"));
  if (!bytes) return missing();
  return new Response(new Uint8Array(bytes), {
    headers: {
      "Content-Type": "image/webp",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
