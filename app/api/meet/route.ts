import { ModalStatus, validateAttendee } from "@/lib/portal/attendee";
import { validateRecall } from "@/lib/portal/recall";
import { canRecordAttendance, type Person } from "@/lib/portal/model";
import { calendarScope, settingsScope } from "@/lib/portal/google-agenda";
import { scheduleMeet, scheduleAgenda, resumeAgenda } from "@/lib/portal/meet-queue";
import { auditScopes, syncSheet } from "@/lib/portal/sheet";
import { after } from "next/server";
import { NextRequest, NextResponse } from "next/server";
import { randomBytes, createHash } from "node:crypto";
import { sealData, unsealData } from "iron-session";
import { getSession } from "@/lib/auth/session";
import { origin } from "@/lib/portal/mail";
import { current, check, audit } from "@/lib/portal/accounts";
import { verifyOrigin } from "@/lib/portal/request";
import { readJson } from "@/lib/portal/request";
import { Problem } from "@/lib/portal/accounts";
import { endOf, startOf } from "@/lib/portal/attendance";
import { z } from "zod";
import { googleToken, scope, accessToken, collect } from "@/lib/portal/meet";
import { transact } from "@/lib/portal/store";
import { freshState } from "@/lib/portal/directory";
const canConfigureMeet = (user: Person) =>
  user.role === "EXECUTIVE" && canRecordAttendance(user);
const cookie = "laia-meet-state";
const config = () => ({ password: process.env.SESSION_SECRET!, ttl: 600 });
type Flow = {
  state: string;
  verifier: string;
  institution: boolean;
  sid: string;
};
const redirectUri = () => origin() + "/api/meet";
export async function POST(req: NextRequest) {
  try {
    verifyOrigin(req, true);
    const session = await getSession();
    check(session && !session.trial);
    const institution = req.nextUrl.searchParams.has("institution");
    if (req.nextUrl.searchParams.has("attendee")) {
      check(canConfigureMeet(session.user) && session.state.googleAgenda && !session.state.attendeeKey);
      const field = z.string().trim().regex(/^[a-zA-Z0-9_.-]{12,256}$/);
      const parsed = z.object({ key:field, secret:field }).safeParse(await readJson(req));
      if (!parsed.success) return Response.json({message:"Formato da chave inválido"},{status:400});
      const input = parsed.data;
      try {
        await validateAttendee(input);
      } catch (err) {
        return Response.json({message:err instanceof ModalStatus ? err.message : "Falha na conexão"},{status:502});
      }
      const sealed = await sealData(input, { password: process.env.SESSION_SECRET!, ttl: 0 });
      await transact(s => {
        const user = current(s, session.sid);
        check(canConfigureMeet(user) && s.googleAgenda && !s.attendeeKey);
        s.attendeeKey = sealed;
        audit(s, user.id, user.id, "Attendee e Whisper configurados");
      });
      after(resumeAgenda);
      return Response.json({ok:true});
    }
    if (req.nextUrl.searchParams.has("recall")) {
      check(canConfigureMeet(session.user) && session.state.googleAgenda && !session.state.recallKey);
      const { key } = z.object({ key: z.string().trim().regex(/^[a-zA-Z0-9_.-]{16,256}$/) }).parse(await readJson(req));
      await validateRecall(key);
      const sealed = await sealData({ recall: key }, { password: process.env.SESSION_SECRET!, ttl: 0 });
      await transact(s => {
        const user = current(s, session.sid);
        check(canConfigureMeet(user) && s.googleAgenda && !s.recallKey);
        s.recallKey = sealed;
        audit(s, user.id, user.id, "Transcrição em nuvem configurada");
      });
      after(resumeAgenda);
      return Response.json({ok:true});
    }
    if (req.nextUrl.searchParams.has("check")) {
      check(canConfigureMeet(session.user));
      const input = z
        .object({
          link: z
            .string()
            .regex(/^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/),
          date: z.iso.date(),
          time: z.iso.time({ precision: -1 }),
          end: z.iso.datetime({ local: true, precision: -1 }),
        })
        .parse(await readJson(req));
      const end = endOf(input);
      check(
        end > startOf(input) &&
          end - startOf(input) <= 86400000 &&
          end <= Date.now() &&
          Date.now() - end < 30 * 86400000,
      );
      try {
        const sample = await collect(
          input,
          await accessToken(session.state.meetToken),
          AbortSignal.timeout(45000),
        );
        return Response.json(
          {
            message:
              sample.participants.length +
              " participantes · " +
              sample.participants.reduce((n, p) => n + p.intervals.length, 0) +
              " sessões",
          },
          { headers: { "Cache-Control": "no-store" } },
        );
      } catch (e) {
        return Response.json(
          {
            message: e instanceof Problem ? e.message : "Consulta indisponível",
          },
          { status: 422 },
        );
      }
    }
    check(
      institution
        ? canConfigureMeet(session.user)
        : session.user.id !== "root",
    );
    const dest = origin() + (institution ? "/frequencia" : "/perfil");
    if (req.nextUrl.searchParams.has("agenda")) {
      check(institution && session.state.googleAgenda);
      await scheduleAgenda(true);
      return NextResponse.redirect(dest, 303);
    }
    if (req.nextUrl.searchParams.has("sync")) {
      check(institution && session.state.sheetAccess);
      await syncSheet();
      return NextResponse.redirect(dest, 303);
    }
    if (req.nextUrl.searchParams.has("remove")) {
      await transact((s) => {
        const u = current(s, session.sid);
        if (institution) {
          check(canConfigureMeet(u));
          delete s.attendeeKey;
          delete s.recallKey;
          delete s.meetToken;
          delete s.googleAgenda;
          delete s.sheetAccess;
          delete s.sheetResult;
          delete s.sheetLease;
        } else {
          delete u.googleId;
          delete u.googleEmail;
        }
        audit(s, u.id, u.id, "Conta Google desconectada");
      });
      return NextResponse.redirect(dest, 303);
    }
    if (
      !process.env.GOOGLE_MEET_CLIENT_ID ||
      !process.env.GOOGLE_MEET_CLIENT_SECRET
    )
      return NextResponse.redirect(dest + "?google=config", 303);
    const state = randomBytes(32).toString("base64url"),
      verifier = randomBytes(48).toString("base64url");
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = new URLSearchParams({
      client_id: process.env.GOOGLE_MEET_CLIENT_ID,
      redirect_uri: redirectUri(),
      response_type: "code",
      scope:
        "openid email" +
        (institution
          ? " " +
            [
              scope, calendarScope, settingsScope,
              ...(process.env.ATTENDANCE_SHEET_ID ? auditScopes : []),
            ].join(" ")
          : ""),
      access_type: institution ? "offline" : "online",
      ...(institution ? { login_hint: "laia@dcomp.ufs.br", prompt: "consent" } : { prompt: "select_account" }),
      state,
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    }).toString();
    // A navegação para o Google começa depois de concluir o POST local.
    const target = url.href.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
    const response = new NextResponse(
      '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta http-equiv="refresh" content="0;url=' +
        target +
        '"><a href="' +
        target +
        '">Continuar no Google</a></html>',
      {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        },
      },
    );
    response.cookies.set(
      cookie,
      await sealData(
        { sid: session.sid, state, verifier, institution },
        config(),
      ),
      {
        httpOnly: true,
        sameSite: "lax",
        secure: origin().startsWith("https:"),
        path: "/api/meet",
        maxAge: 600,
      },
    );
    return response;
  } catch {
    return new Response("Não foi possível iniciar a conexão.", { status: 403 });
  }
}
export async function GET(req: NextRequest) {
  let dest = "/perfil";
  try {
    const { sid, state, verifier, institution } = await unsealData<Flow>(
      req.cookies.get(cookie)?.value || "",
      config(),
    );
    const code = req.nextUrl.searchParams.get("code");
    check(
      state && code && state === req.nextUrl.searchParams.get("state") && sid,
    );
    dest = institution ? "/frequencia" : "/perfil";
    const actor = current(await freshState(), sid);
    if (institution) check(canConfigureMeet(actor));
    const token = await googleToken({
      code,
      code_verifier: verifier,
      grant_type: "authorization_code",
      redirect_uri: redirectUri(),
    });
    const r = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: "Bearer " + token.access_token },
      redirect: "error", cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    check(r.ok);
    const { sub, email, email_verified } = await r.json();
    check(
      email_verified === true &&
        typeof email === "string" &&
        typeof sub === "string" &&
        /^\d+$/.test(sub),
    );
    await transact(async (s) => {
      const u = current(s, sid);
      if (institution) {
        check(
          canConfigureMeet(u) &&
            email.toLowerCase() === "laia@dcomp.ufs.br" &&
            token.refresh_token &&
            token.scope?.split(" ").includes(scope),
        );
        const grants = new Set(token.scope?.split(" "));
        if (!grants.has(calendarScope) || (s.googleAgenda?.settings && !grants.has(settingsScope))) throw new Problem();
        if (s.sheetAccess && !auditScopes.every(x => grants.has(x))) throw new Problem();
        s.googleAgenda = {
          since: s.googleAgenda?.since ?? Date.now(), settings: grants.has(settingsScope),
        };
        s.sheetAccess =
          !!process.env.ATTENDANCE_SHEET_ID &&
          auditScopes.every((x) => token.scope?.split(" ").includes(x));
        delete s.sheetResult;
        s.meetToken = await sealData(
          { refresh: token.refresh_token },
          { ...config(), ttl: 0 },
        );
      } else {
        check(
          u.id !== "root" &&
            !Object.values(s.users).some(
              (p) =>
                p.id !== u.id &&
                (p.googleId === "users/" + sub ||
                  p.email?.toLowerCase() === email.toLowerCase()),
            ),
        );
        u.googleId = "users/" + sub;
        u.googleEmail = email;
      }
      audit(
        s,
        u.id,
        u.id,
        institution
          ? "Meet institucional autorizado"
          : "Conta Google verificada",
      );
    });
    if (institution) { after(resumeAgenda); after(() => scheduleMeet()); after(syncSheet); }
    dest += "?google=ok";
  } catch {
    dest += "?google=erro";
  }
  // A same-origin navigation restores the strict session cookie after OAuth.
  const response = new NextResponse(
    '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta http-equiv="refresh" content="0;url=' +
      dest +
      '"><a href="' +
      dest +
      '">Voltar ao LaIAMAP</a></html>',
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      },
    },
  );
  response.cookies.set(cookie, "", { path: "/api/meet", maxAge: 0 });
  return response;
}
