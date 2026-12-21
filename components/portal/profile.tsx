"use client";
import {GoogleResult} from "./google-result";
import { useState, useEffect } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  Pencil,
  GraduationCap,
  Contact,
  Shapes,
  ShieldCheck,
} from "lucide-react";
import {
  AVAILABILITY_OPTIONS,
  type PublicMemberProfile,
} from "@/lib/forms/profile";
import { technologyNames, communicationNames } from "@/lib/forms/skill-catalog";
import {courseName} from "@/lib/courses";
import catalog from "@/lib/forms/ufs-courses.json";
import type { Person } from "@/lib/portal/model";
import { color } from "./colors";
import { Multi, Field, Pick, Required, rows, day } from "./common";
import "./portal.css";
type Data = PublicMemberProfile & { login?: string };
const warn = "Descartar as alterações não salvas?";
async function request(body?: FormData) {
  const r = await fetch("/api/perfil", {
    method: body ? "POST" : "GET",
    body,
    cache: "no-store",
  });
  const result = await r.json();
  if (!r.ok) throw Error(result.error);
  return result;
}
export function Profile({
  me,
  technicalScore,googleEmail,
}: {
  me: Person;
  technicalScore: number | null;googleEmail?:string;
}) {
  const [broken, hide] = useState("");
  const [p, set] = useState<Data>(),
    [edit, toggle] = useState(false),
    [dirty, mark] = useState(false),
    [busy, lock] = useState(false),
    [msg, tell] = useState(""),
    [mail, change] = useState(""),
    [preview, photo] = useState("");
  useEffect(() => {
    if (me.id === "root") return;
    let active = true;
    request()
      .then((d) => {
        if (active) set(d);
      })
      .catch((e) => tell(e.message));
    return () => {
      active = false;
    };
  }, [me.id]);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  useEffect(() => {
    if (!dirty) return;
    const exit = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    const click = (e: MouseEvent) => {
      if (
        e.target instanceof Element &&
        e.target.closest("a,form[action] button[type=submit]") &&
        !confirm(warn)
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", exit);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", exit);
      document.removeEventListener("click", click, true);
    };
  }, [dirty]);
  if (!p)
    return (
      <main className="dashboard-main portal" id="main-content">
        <h1>Meu perfil</h1>
        <p role="status">
          {me.id === "root"
            ? "Entre com sua conta individual para consultar e editar o perfil."
            : msg || "Carregando seu perfil…"}
        </p>
      </main>
    );
  const tone = color(me.teams[0]),
    src = preview || (broken === p.photo ? "" : p.photo);
  const fields = [
    src,
    p.name,
    p.email,
    p.phone,
    p.course,
    p.period,
    p.availability,
    p.interests.length,
    p.techs.length || p.additionalTechs?.length,
    p.communication?.length,
    p.professional || p.academic,
    p.birthday,
  ];
  const percent = Math.round(
    (fields.filter(Boolean).length * 100) / fields.length,
  );
  const changed =
    mail.trim().toLowerCase() !== p.email.trim().toLowerCase() &&
    mail.trim().toLowerCase() !== p.login;
  const cancel = () => {
    if (!dirty || confirm(warn)) {
      toggle(false);
      mark(false);
      photo("");
      tell("");
    }
  };
  const send = async (f: FormData, code = false) => {
    if (busy) return;
    lock(true);
    tell("");
    try {
      const data = new FormData();
      data.set("viewer", me.id);
      data.set("email", String(f.get("email")).trim().toLowerCase());
      if (code) {
        data.set("action", "code");
        data.set("password", String(f.get("password")));
      } else {
        const answer: Record<string, unknown> = {
          revision: p.revision,
          confirmed: f.has("confirmed"),
          email: data.get("email"),
        };
        for (const key of [
          "name",
          "phone",
          "birthday",
          "period",
          "course",
          "availability",
          "professional",
          "academic",
        ])
          answer[key] = f.get(key);
        for (const key of [
          "techs",
          "interests",
          "communication",
          "additionalTechs",
        ])
          answer[key] = f.getAll(key);
        data.set("answer", JSON.stringify(answer));
        data.set("code", String(f.get("code") || ""));
        const file = f.get("photo");
        if (file) data.set("photo", file);
      }
      const result = await request(data);
      tell(result.message);
      if (!code) {
        mark(false);
        toggle(false);
        photo("");
        set(await request());
      }
    } catch (e) {
      tell(e instanceof Error ? e.message : "Falha ao salvar.");
    } finally {
      lock(false);
    }
  };
  const values = (items: Record<string, string | string[] | undefined>) => (
    <dl className={rows}>
      {Object.entries(items).map(([k, value]) => (
        <div className="min-w-0" key={k}>
          <dt className="mb-1 text-xs text-muted-foreground">{k}</dt>
          <dd>
            {Array.isArray(value) ? (
              value.length ? (
                <div className="flex flex-wrap gap-1">
                  {value.map((x) => (
                    <span
                      className="rounded-full bg-secondary px-2 py-1 text-xs"
                      key={x}
                    >
                      {x}
                    </span>
                  ))}
                </div>
              ) : (
                "—"
              )
            ) : (
              value || "—"
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
  return (
    <main id="main-content" className="dashboard-main portal">
      <div className="mx-auto grid w-full max-w-4xl gap-5">
        <div className="bar">
          <h1>Meu perfil</h1>
          {!edit && (
            <button
              className="btn"
              onClick={() => {
                toggle(true);
                change(p.email);
                tell("");
              }}
            >
              <Pencil size={15} />
              Editar perfil
            </button>
          )}
        </div>
        <header
          className="flex flex-wrap items-center gap-5 rounded-2xl border p-6"
          style={{
            background: "linear-gradient(115deg," + tone + "28,transparent)",
          }}
        >
          <div
            className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-full border-2 bg-card text-2xl font-bold"
            style={{ borderColor: tone, color: tone }}
          >
            {src ? (
              <Image
                unoptimized
                src={src}
                onError={() => hide(src)}
                alt="Foto de perfil"
                width={80}
                height={80}
                className="size-full object-cover"
              />
            ) : (
              p.name
                .split(" ")
                .slice(0, 2)
                .map((n) => n[0])
                .join("")
            )}
          </div>
          <div className="min-w-0 flex-1 basis-48">
            <div className="text-xl font-bold">{p.name}</div>
            <p style={{ color: tone }}>
              {me.position} · {me.teams.join(" / ")}
            </p>
            <small>{me.since && "Na liga desde " + me.since}</small>
          </div>
          <div className="w-full sm:w-44">
            <strong>{percent}%</strong> do perfil preenchido
            <div className="mt-2 h-2 rounded-full bg-secondary">
              <div
                className="h-full rounded-full transition-all"
                style={{ width: percent + "%", background: tone }}
              />
            </div>
          </div>
        </header>
        {!edit ? (
          <>
            {me.id !== "root" && (<>
              <section className="box">
                <Link className="btn" href="/perfil?minhaFrequencia=1">Minha frequência</Link>
                <GoogleResult/><h2>Google Meet</h2>
                <p>Vincule a conta usada nas reuniões para reconhecer suas entradas e saídas. Não acessamos áudio, vídeo ou transcrições.</p>
                {!me.trial&&<form method="post" action={googleEmail?"/api/meet?remove":"/api/meet"}><button className="btn">{googleEmail?"Desvincular "+googleEmail:"Vincular conta Google"}</button></form>}
              </section>
              <section className="box">
                <h2>Nota técnica</h2>
                <strong className="text-3xl text-violet-200">
                  {technicalScore === null
                    ? "Dados insuficientes"
                    : `${technicalScore.toFixed(1).replace(".",",")} / 10`}
                </strong>
                <p className="mt-2 text-sm text-muted-foreground">
                  Calculada automaticamente com base nos registros dos últimos 90 dias.
                </p>
              </section></>
            )}
            <section className="box">
              <h2>
                <Contact className="mr-2 inline" size={18} />
                Contato
              </h2>
              {values({
                "E-mail": p.email,
                Telefone: p.phone,
                Aniversário: p.birthday && day(p.birthday),
                "Link profissional": p.professional,
                "Link acadêmico": p.academic,
              })}
            </section>
            <section className="box">
              <h2>
                <GraduationCap className="mr-2 inline" size={19} />
                Formação e disponibilidade
              </h2>
              {values({
                Curso: courseName(p.course)??undefined,
                Matrícula: p.registration,
                Período: p.period,
                Disponibilidade: p.availability,
              })}
            </section>
            <section className="box">
              <h2>
                <Shapes className="mr-2 inline" size={18} />
                Interesses e competências
              </h2>
              {values({
                "Áreas de interesse": p.interests,
                Tecnologias: p.techs,
                "Outras tecnologias": p.additionalTechs,
                Comunicação: p.communication,
              })}
            </section>
            <section className="box">
              <h2>
                <ShieldCheck className="mr-2 inline" size={18} />
                Segurança
              </h2>
              <p>Acesso individual · {p.login}</p>
              {!me.trial && (
                <a className="text-violet-300 underline" href="/conta?recover">
                  Redefinir senha por e-mail
                </a>
              )}
            </section>
          </>
        ) : (
          <form
            className="grid gap-4"
            onChange={() => mark(true)}
            onSubmit={(e) => {
              e.preventDefault();
              void send(new FormData(e.currentTarget));
            }}
          >
            <fieldset className="grid min-w-0 gap-4" disabled={busy}>
              <section className="box">
                <h2>Dados pessoais</h2>
                {!me.trial && (
                  <label>
                    Foto de perfil · até 3 MB
                    <input
                      type="file"
                      name="photo"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        photo(f ? URL.createObjectURL(f) : "");
                      }}
                    />
                  </label>
                )}
                <Field
                  name="name"
                  label="Nome completo"
                  required
                  value={p.name}
                />
                <div className={rows}>
                  <Field
                    name="phone"
                    type="tel"
                    label="Telefone com DDD"
                    required
                    value={p.phone}
                  />
                  <Field
                    name="birthday"
                    type="date"
                    label="Aniversário"
                    value={p.birthday}
                  />
                </div>
                <label>
                  E-mail
                  <Required />
                  <input
                    type="email"
                    name="email"
                    readOnly={me.trial}
                    required
                    value={mail}
                    onChange={(e) => change(e.target.value)}
                  />
                </label>
                {changed && (
                  <>
                    <Field
                      name="password"
                      type="password"
                      label="Senha atual"
                      required
                    />
                    <button
                      type="button"
                      className="btn"
                      onClick={(e) =>
                        void send(new FormData(e.currentTarget.form!), true)
                      }
                    >
                      Enviar código ao novo e-mail
                    </button>
                    <Field name="code" label="Código recebido" required />
                  </>
                )}
                <div className={rows}>
                  <Field
                    type="url"
                    name="professional"
                    label="Link profissional (https)"
                    value={p.professional}
                  />
                  <Field
                    type="url"
                    name="academic"
                    label="Link acadêmico (https)"
                    value={p.academic}
                  />
                </div>
              </section>
              <section className="box">
                <h2>Formação e disponibilidade</h2>
                {p.progress && (
                  <small>
                    Recuperamos seu rascunho anterior. Confira antes de salvar.
                  </small>
                )}
                <label>
                  Curso
                  <Required />
                  <input
                    name="course"
                    required
                    list="courses"
                    defaultValue={p.progress?.course ?? p.course}
                  />
                </label>
                <datalist id="courses">
                  {[...new Set(catalog.courses.map((c) => c[0]))].map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
                <div className={rows}>
                  <Field
                    name="period"
                    type="number"
                    label="Período"
                    value={p.period}
                  />
                  <Pick
                    name="availability"
                    label="Disponibilidade semanal"
                    options={[...AVAILABILITY_OPTIONS]}
                    empty="Selecione"
                    required
                    value={p.progress?.availability ?? p.availability}
                  />
                </div>
              </section>
              <section className="box">
                <h2>Interesses e competências</h2>
                <div className={rows}>
                  {(
                    [
                      ["interests", "Áreas de interesse", p.interestOptions],
                      ["techs", "Tecnologias", p.techOptions],
                      [
                        "additionalTechs",
                        "Outras tecnologias",
                        [...technologyNames],
                      ],
                      ["communication", "Comunicação", [...communicationNames]],
                    ] as const
                  ).map(([key, label, options]) => (
                    <Multi
                      key={key}
                      name={key}
                      options={[...options]}
                      label={label}
                      values={p.progress?.[key] ?? p[key]}
                    />
                  ))}
                </div>
              </section>
              <label>
                <input type="checkbox" name="confirmed" required /> Conferi os
                dados do meu perfil
                <Required />
              </label>
              <div className="bar">
                <button type="button" className="btn" onClick={cancel}>
                  Cancelar
                </button>
                <button type="submit" className="primary">
                  {busy ? "Salvando…" : "Salvar alterações"}
                </button>
              </div>
            </fieldset>
          </form>
        )}
        {msg && (
          <p
            className="sticky bottom-4 rounded-xl border bg-secondary p-4"
            role="status"
          >
            {msg}
          </p>
        )}
      </div>
    </main>
  );
}
