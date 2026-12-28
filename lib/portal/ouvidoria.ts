import { randomUUID } from "node:crypto";
import { sealData, unsealData } from "iron-session";
import { z } from "zod";
import { check, Problem } from "./accounts.ts";
import { deliverAnonymous } from "./mail.ts";
import { transact } from "./store.ts";
import type { Person, State, User } from "./model.ts";

const lifetime = 600;
const schema = z
  .object({
    ticket: z.string().min(40).max(1500).endsWith("~2"),
    team: z.string().max(80),
    message: z.string().trim().min(1).max(4000),
  })
  .strict();
const permit = z
  .object({
    purpose: z.literal("ouvidoria"),
    nonce: z.string().uuid(),
    until: z.number().int(),
  })
  .strict();

function mailbox(u: User) {
  return (u.contact || u.email || "").trim().toLowerCase();
}
export function destinations(state: State) {
  const recipients = new Map<string, string>();
  const people = Object.values(state.users);
  for (const u of people) {
    if (
      u.id === "root" ||
      u.pending ||
      u.local ||
      u.trial ||
      u.detached ||
      u.status !== "ACTIVE" ||
      u.role !== "DIRECTOR" ||
      u.position !== "Diretor"
    )
      continue;
    const address = mailbox(u);
    if (
      !z.string().email().safeParse(address).success ||
      address === "laia@dcomp.ufs.br" ||
      people.some(
        (p) =>
          p.id !== u.id &&
          [p.contact, p.email].some((e) => e?.trim().toLowerCase() === address),
      )
    )
      continue;
    for (const team of u.teams) {
      if (!team || team === "Exec" || team.length > 80 || /[\r\n@]/.test(team))
        continue;
      // Never guess which of two officeholders should see a sensitive report.
      recipients.set(team, recipients.has(team) ? "" : address);
    }
  }
  return new Map([...recipients].filter(([, address]) => address));
}
export function issuePermit(user: Person, expires: number) {
  check(
    expires > Date.now() &&
      !user.trial &&
      !user.local &&
      !user.pending &&
      user.status === "ACTIVE" &&
      user.id !== "root" &&
      !(user as User).detached,
  );
  return sealData(
    {
      purpose: "ouvidoria",
      nonce: randomUUID(),
      until: Math.min(expires, Date.now() + lifetime * 1000),
    },
    { password: process.env.SESSION_SECRET!, ttl: lifetime },
  );
}

export async function sendReport(input: unknown, send = deliverAnonymous) {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new Problem("Confira os campos.", 400);
  const { ticket, team, message } = parsed.data;
  const verified = permit.safeParse(
    await unsealData(ticket, {
      password: process.env.SESSION_SECRET!,
      ttl: lifetime,
    }).catch(() => null),
  );
  check(verified.success && verified.data.until > Date.now());
  const { nonce, until } = verified.data;
  const copy = await transact((s) => {
    const address = team ? destinations(s).get(team) : undefined;
    if (team && !address) throw new Problem("Diretoria indisponível.", 409);
    const now = Date.now(),
      key = "ouvidoria:" + nonce;
    check(until > now && !s.attempts[key]);
    // A shared quota and a one-use random nonce, never a per-member history.
    const quota = s.attempts.ouvidoria;
    if (!quota || quota.expires <= now)
      s.attempts.ouvidoria = { count: 0, expires: now + 300000 };
    if (s.attempts.ouvidoria.count >= 30)
      throw new Problem("Tente novamente em alguns minutos.", 429);
    s.attempts.ouvidoria.count++;
    s.attempts[key] = { count: 1, expires: until };
    return address;
  });
  await send(message, team, copy);
}
