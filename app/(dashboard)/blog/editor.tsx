"use client";

import Image from "next/image";
import { ImagePlus, Plus, ExternalLink, Newspaper } from "lucide-react";
import Preview from "./preview";
import { useEffect, useState } from "react";
import type { News } from "@/lib/portal/news";

const fields = [
  ["title", "Título", 140],
  ["summary", "Resumo do destaque", 340],
  ["body", "Texto da notícia", 30000],
  ["category", "Categoria", 40],
  ["byline", "Assinatura pública", 90],
  ["source", "Fonte", 100],
  ["sourceUrl", "Link da fonte (opcional)", 600],
  ["alt", "Descrição da imagem", 220],
  ["credit", "Crédito da foto", 100],
] as const;
const defaults = {
  category: "Institucional",
  byline: "Comunicação da LaIA",
  source: "LaIA",
};
const button =
  "rounded-xl bg-secondary px-4 py-3 text-sm font-medium hover:brightness-125 disabled:opacity-50";
const primary = button.replace("bg-secondary", "bg-primary text-white");
const site = "https://laia-portal.vercel.app/#/blog";

export default function Editor({ initial, simulation=false }: { initial: News[]; simulation?:boolean }) {
  const [list, setList] = useState(initial);
  const [editing, setEditing] = useState<News | null>(null);
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState("");
  useEffect(
    () => () => {
      if (preview.startsWith("blob:")) URL.revokeObjectURL(preview);
    },
    [preview],
  );

  async function edit(item: News) {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(
        "/api/noticias?body=" + item.id + "&v=" + item.revision,
        { cache: "no-store" },
      );
      if (!response.ok) throw Error();
      setDraft({ ...item, body: await response.json() });
      setEditing(item);
      setPreview("/api/noticias?cover=" + item.id + "&v=" + item.revision);
    } catch {
      setMessage("Não foi possível abrir a notícia. Recarregue a página.");
    } finally {
      setBusy(false);
    }
  }

  function close() {
    setEditing(null);
    setDraft(null);
    setPreview("");
  }

  async function submit(form: FormData, item: News | null, remove = false) {
    if(simulation){setMessage("Simulação concluída. A notícia não foi publicada.");return;}
    if (
      busy ||
      !confirm(
        remove
          ? "Retirar e excluir definitivamente a notícia “" +
              item?.title +
              "” e sua capa?"
          : "Publicar este conteúdo no site oficial da LaIA? Todos poderão vê-lo.",
      )
    )
      return;
    setBusy(true);
    setMessage("");
    form.set("action", remove ? "remove" : item ? "update" : "publish");
    if (item) {
      form.set("id", item.id);
      form.set("revision", item.revision);
    }
    try {
      const response = await fetch("/api/blog", { method: "POST", body: form });
      const data = await response.json();
      if (!response.ok) {
        setMessage(data.error || "Não foi possível salvar.");
        return;
      }
      setList(data);
      close();
      setMessage(
        remove
          ? "Notícia retirada."
          : "Notícia publicada. O site será atualizado em instantes.",
      );
    } catch {
      setMessage(
        "Sem confirmação do servidor. Verifique o blog antes de reenviar.",
      );
    } finally {
      setBusy(false);
    }
  }

  const notice = (
    <p
      role="status"
      className="empty:hidden rounded-xl border bg-card p-3 text-sm wrap-anywhere"
    >
      {message}
    </p>
  );
  return (
    <main id="main-content" className="dashboard-main max-w-[1440px]!">
      {!draft ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <a
              href={site}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center gap-2 text-sm hover:underline"
            >
              Ver blog <ExternalLink size={16} />
            </a>
            <button
              disabled={busy}
              className={primary + " inline-flex items-center gap-2"}
              onClick={() => {
                setDraft(defaults);
                setMessage("");
              }}
            >
              <Plus size={17} />
              Nova notícia
            </button>
          </div>
          {notice}
          <section aria-label="Publicações" className="grid grid-cols-1 gap-3">
            {!list.length && (
              <div className="rounded-2xl border bg-card px-5 py-10 text-center">
                <Newspaper
                  className="mx-auto mb-4 text-muted-foreground"
                  size={34}
                />
                <h1 className="text-lg font-semibold">
                  Nenhuma publicação pelo LaIAMAP
                </h1>
                <p className="mt-2 text-sm text-muted-foreground">
                  Crie uma notícia para vê-la aqui.
                </p>
              </div>
            )}
            {list.map((item) => (
              <article
                key={item.id}
                className="grid min-w-0 grid-cols-1 items-center gap-4 rounded-2xl border bg-card p-4 sm:grid-cols-[1fr_auto]"
              >
                <div className="min-w-0 wrap-anywhere">
                  <p className="mb-1 text-sm text-muted-foreground">
                    {item.category} · {item.date.split("-").reverse().join("/")}
                  </p>
                  <a
                    className="block font-semibold hover:underline"
                    href={site + "/" + item.id}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {item.title}
                  </a>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    disabled={busy}
                    className={button}
                    onClick={() => edit(item)}
                  >
                    Editar
                  </button>
                  <button
                    disabled={busy}
                    className={button + " text-rose-300"}
                    onClick={() => submit(new FormData(), item, true)}
                  >
                    Retirar do ar
                  </button>
                </div>
              </article>
            ))}
          </section>
        </>
      ) : (
        <form
          className="grid min-w-0 grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] xl:gap-6"
          onSubmit={(event) => {
            event.preventDefault();
            void submit(new FormData(event.currentTarget), editing);
          }}
        >
          <div className="row-start-2 min-w-0 space-y-4">
            {(["Conteúdo", "Imagem de capa", "Autoria e fonte"] as const).map(
              (heading, index) => (
                <fieldset
                  disabled={busy}
                  key={heading}
                  className="min-w-0 rounded-2xl border bg-card p-4 sm:p-5"
                >
                  <legend className="sr-only">{heading}</legend>
                  <h2 aria-hidden className="mb-4 font-semibold">
                    {heading}
                  </h2>
                  <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
                    {index === 1 && (
                      <label className="relative flex min-w-0 cursor-pointer items-center gap-3 rounded-xl border border-dashed bg-background p-3 focus-within:ring-2 focus-within:ring-primary sm:col-span-2">
                        {preview ? (
                          <Image
                            unoptimized
                            width={72}
                            height={72}
                            src={preview}
                            alt=""
                            className="size-16 shrink-0 rounded-lg object-cover"
                          />
                        ) : (
                          <ImagePlus className="shrink-0" size={24} />
                        )}
                        <span className="min-w-0 text-sm">
                          {preview ? "Trocar imagem" : "Escolher imagem"}
                          <span className="mt-1 block text-xs text-muted-foreground">
                            JPG, PNG ou WebP · até 4 MB
                          </span>
                        </span>
                        <input
                          className="absolute inset-0 size-full scroll-mt-36 cursor-pointer opacity-0"
                          name="cover"
                          type="file"
                          required={!editing}
                          accept="image/jpeg,image/png,image/webp"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            const invalid =
                              file &&
                              (file.size > 4000000 ||
                                ![
                                  "image/jpeg",
                                  "image/png",
                                  "image/webp",
                                ].includes(file.type));
                            if (invalid) e.target.value = "";
                            e.target.setCustomValidity(
                              invalid
                                ? "Escolha uma imagem JPG, PNG ou WebP de até 4 MB."
                                : "",
                            );
                            if (invalid) {
                              e.target.reportValidity();
                              if (editing) e.target.setCustomValidity("");
                            }
                            setPreview(
                              file && !invalid
                                ? URL.createObjectURL(file)
                                : editing
                                  ? "/api/noticias?cover=" +
                                    editing.id +
                                    "&v=" +
                                    editing.revision
                                  : "",
                            );
                          }}
                        />
                      </label>
                    )}
                    {fields
                      .filter(([name]) =>
                        index === 0
                          ? ["title", "summary", "body", "category"].includes(
                              name,
                            )
                          : index === 1
                            ? ["alt", "credit"].includes(name)
                            : ["byline", "source", "sourceUrl"].includes(name),
                      )
                      .map(([name, label, maxLength]) => {
                        const props = {
                          name,
                          maxLength,
                          required: name !== "sourceUrl",
                          value: draft[name] ?? "",
                          onChange: (
                            e: React.ChangeEvent<
                              HTMLInputElement | HTMLTextAreaElement
                            >,
                          ) => setDraft({ ...draft, [name]: e.target.value }),
                          className:
                            "block mt-2 scroll-mt-36 w-full min-w-0 rounded-xl border bg-background px-3 py-2.5 text-base focus-visible:outline-2 focus-visible:outline-primary",
                        };
                        return (
                          <label
                            className={
                              "min-w-0 text-sm " +
                              (index === 0 || name === "sourceUrl"
                                ? "sm:col-span-2"
                                : "")
                            }
                            key={name}
                          >
                            <span className="flex justify-between gap-2">
                              {label}
                              {["title", "summary", "body"].includes(name) && (
                                <small
                                  aria-hidden
                                  className="text-muted-foreground tabular-nums"
                                >
                                  {props.value.length}/{maxLength}
                                </small>
                              )}
                            </span>
                            {name === "body" ||
                            name === "summary" ||
                            name === "title" ? (
                              <textarea
                                {...props}
                                rows={
                                  name === "body" ? 8 : name === "title" ? 2 : 3
                                }
                              />
                            ) : (
                              <input
                                {...props}
                                type={name === "sourceUrl" ? "url" : "text"}
                                placeholder={
                                  name === "sourceUrl" ? "https://" : undefined
                                }
                              />
                            )}
                          </label>
                        );
                      })}
                  </div>
                </fieldset>
              ),
            )}
            {notice}
            <div className="grid grid-cols-1 gap-2 pb-4 sm:flex sm:flex-row-reverse">
              <button disabled={busy} className={primary}>
                {busy
                  ? "Salvando…"
                  : editing
                    ? "Publicar alterações"
                    : simulation?"Simular publicação":"Publicar no site"}
              </button>
              <button
                type="button"
                disabled={busy}
                className={button}
                onClick={() => {
                  if (confirm("Descartar as alterações?")) {
                    close();
                    setMessage("");
                  }
                }}
              >
                Cancelar
              </button>
            </div>
          </div>
          <Preview draft={draft} cover={preview} editing={!!editing} />
        </form>
      )}
    </main>
  );
}
