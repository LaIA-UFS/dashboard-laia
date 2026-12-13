import { randomInt, randomUUID, createHmac } from "node:crypto";
import { z } from "zod";
import { revalidateTag } from "next/cache";
import { getSession } from "@/lib/auth/session";
import { ADMIN_EMAIL, verifyPassword } from "@/lib/auth/credentials";
import { profileAnswerSchema } from "@/lib/forms/profile";
import {
  loadMemberProfile,
  saveMemberProfile,
  ProfileNotionError,
} from "@/lib/forms/notion-profile";
import { uploadPhoto } from "@/lib/forms/photo";
import { technologyNames, communicationNames } from "@/lib/forms/skill-catalog";
import {
  createResponseStore,
  getResponseStoreConfig,
  ResponseStoreError,
} from "@/lib/forms/response-store";
import { getNotionConfig } from "@/lib/notion/config";
import { current, check, Problem, audit } from "@/lib/portal/accounts";
import { transact } from "@/lib/portal/store";
import { deliver } from "@/lib/portal/mail";
import { limit } from "@/lib/portal/signup";
const json = (data: unknown, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
const digest = (sid: string, email: string, code: string) =>
  createHmac("sha256", process.env.SESSION_SECRET!)
    .update([sid, email, code].join("/"))
    .digest("hex");
async function handle(request?: Request) {
  try {
    const session = await getSession();
    if (!session) return json({ error: "Entre novamente." }, 401);
    const { sid, state } = session,
      u = current(state, sid),
      id = u.id;
    check(id !== "root");
    if (session.trial) {
      const email =
        (u.role === "DIRECTOR" ? "diretor" : "membro") + "@example.invalid";
      if (!request)
        return json({
          name: u.name,
          email,
          phone: "",
          techs: [],
          interests: [],
          interestOptions: ["Inteligência artificial", "Ciência de dados"],
          techOptions: [...technologyNames],
          login: email,
          revision: "0".repeat(64),
          ...state.testProfiles?.[id],
        });
      check(
        new URL(request.headers.get("origin") || "https://invalid.invalid")
          .host === request.headers.get("host") &&
          Number(request.headers.get("content-length")) < 3200000,
      );
      const f = await request.formData();
      check(!f.has("action") && f.get("viewer") === id);
      const answer = profileAnswerSchema.parse(
        JSON.parse(String(f.get("answer"))),
      );
      check(answer.email === email);
      await transact((s) => {
        const p = current(s, sid);
        p.name = answer.name;
        (s.testProfiles ??= {})[p.id] = answer;
      }, session.trial);
      return json({ message: "Perfil de teste salvo." });
    }
    const cfg = getNotionConfig(),
      config = {
        members: cfg.members,
        token: process.env.NOTION_FORM_TOKEN?.trim() || cfg.token,
      };
    const storage = getResponseStoreConfig(),
      store = storage && createResponseStore(storage, cfg.members);
    if (!request) {
      const [{ profile }, saved] = await Promise.all([
        loadMemberProfile(config, id),
        store?.readFormState(id),
      ]);
      return json({
        ...profile,
        photo:
          "/api/avatar?id=" +
          id.replaceAll("-", "") +
          "&size=profile&v=" +
          profile.revision,
        course: profile.course || saved?.extra?.course || "",
        availability: profile.availability || saved?.extra?.availability || "",
        additionalTechs: saved?.extra?.additionalTechs || [],
        communication: saved?.extra?.communication || [],
        progress: saved?.progress,
        login: u.email,
      });
    }
    check(
      new URL(request.headers.get("origin") || "https://invalid.invalid")
        .host === request.headers.get("host") &&
        Number(request.headers.get("content-length")) < 3200000,
    );
    if (!store) throw new Problem("Armazenamento do perfil indisponível.", 503);
    const form = await request.formData();
    check(form.get("viewer") === id, "A sessão mudou. Recarregue o perfil.");
    const email = z
      .string()
      .trim()
      .toLowerCase()
      .email()
      .max(254)
      .parse(form.get("email"));
    const changed = email !== u.contact && email !== u.email;
    const available = (s: typeof state) =>
      email !== ADMIN_EMAIL &&
      !Object.values(s.users).some(
        (p) =>
          p.id !== id &&
          (p.email === email ||
            p.contact === email ||
            (p.change?.email === email && p.change.until > Date.now())),
      ) &&
      !s.claims?.some(
        (c) => c.user !== id && c.email === email && c.expires > Date.now(),
      );
    if (form.get("action") === "code") {
      await limit("profile/" + id);
      check(
        changed &&
          u.hash &&
          (await verifyPassword(String(form.get("password") || ""), u.hash)),
        "Confira a senha atual e o novo endereço.",
      );
      const code = String(randomInt(100000, 1000000));
      await transact((s) => {
        const p = current(s, sid);
        check(available(s) && p.hash === u.hash, "Endereço indisponível.");
        p.change = {
          email,
          hash: digest(sid, email, code),
          until: Date.now() + 600000,
          tries: 0,
        };
      });
      await deliver(
        email,
        "[LaIAMAP] Confirmar novo e-mail",
        "Seu código de confirmação é " +
          code +
          ". Ele expira em dez minutos. Se não solicitou a troca, ignore esta mensagem.",
        "Meu perfil",
        "/perfil",
        randomUUID(),
      );
      return json({ message: "Código enviado ao novo endereço." });
    }
    const answer = profileAnswerSchema.parse(
      JSON.parse(String(form.get("answer"))),
    );
    check(
      answer.email === email && answer.name.trim().split(/\s+/).length > 1,
      "Confira o nome completo e o e-mail.",
    );
    check(
      answer.additionalTechs?.every((x) => technologyNames.has(x)) &&
        answer.communication?.every((x) => communicationNames.has(x)),
      "Confira as competências selecionadas.",
    );
    if (changed) {
      const ok = await transact((s) => {
        const p = current(s, sid),
          c = p.change;
        if (
          !c ||
          c.email !== email ||
          c.until <= Date.now() ||
          c.tries >= 5 ||
          !available(s)
        )
          return false;
        c.tries++;
        return c.hash === digest(sid, email, String(form.get("code")));
      });
      check(ok, "Confirme o novo e-mail com um código válido.");
    }
    const tx = await store.begin(id, {
      course: answer.course,
      availability: answer.availability,
      additionalTechs: answer.additionalTechs,
      communication: answer.communication,
      submittedAt: new Date().toISOString(),
    });
    try {
      const photo = form.get("photo");
      const upload =
        photo instanceof File && photo.size
          ? await uploadPhoto(config.token, photo)
          : undefined;
      await saveMemberProfile(config, id, answer, fetch, upload?.id);
      revalidateTag("laia-notion", { expire: 0 });
      await transact((s, files) => {
        const p = current(s, sid);
        if (upload) {
          const key = "avatar:" + id.replaceAll("-", "");
          files[key + "-profile.webp"] = upload.profile;
          files[key + "-thumb.webp"] = upload.thumb;
        }
        if (changed) {
          check(available(s) && p.change?.hash === u.change?.hash);
          p.email = email;
          delete p.change;
          s.claims = s.claims?.filter((c) => c.user !== id);
          for (const [k, v] of Object.entries(s.sessions))
            if (k !== sid && v.user === id) delete s.sessions[k];
        }
        p.name = answer.name;
        p.contact = email;
        s.synced = 0;
        audit(s, id, id, "Perfil atualizado");
      });
      await tx.commit();
      revalidateTag("laia-forms", { expire: 0 });
      return json({ message: "Perfil atualizado." });
    } finally {
      await tx.release().catch(() => {});
    }
  } catch (e) {
    if (
      e instanceof Problem ||
      e instanceof ProfileNotionError ||
      e instanceof ResponseStoreError
    )
      return json({ error: e.message }, e.status);
    if (e instanceof z.ZodError)
      return json({ error: "Confira os dados. " + e.issues[0].message }, 400);
    return json(
      {
        error:
          "Não foi possível confirmar a operação. Atualize o perfil e confira os dados.",
      },
      503,
    );
  }
}
export async function GET() {
  return handle();
}
export async function POST(request: Request) {
  return handle(request);
}
