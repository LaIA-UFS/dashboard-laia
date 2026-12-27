"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { Maximize2, Moon, Sun, X } from "lucide-react";

const frameHtml =
  '<!doctype html><html lang="pt-BR" data-theme="light"><head><meta charset="utf-8"><link rel="stylesheet" href="/blog-preview/portal.css"></head><body></body></html>';
type Props = { draft: Record<string, string>; cover: string };
type View = "Matéria" | "Blog" | "Início";

function Content({ draft, cover, view }: { view: View } & Props) {
  const article = view === "Matéria";
  const home = view === "Início";
  const date =
    draft.date ||
    new Date().toLocaleDateString("sv-SE", { timeZone: "America/Maceio" });
  const title = draft.title?.trim() || "Título da notícia";
  const summary =
    draft.summary?.trim() || "O resumo da notícia aparecerá aqui.";
  const meta = (
    <div className="story-meta">
      <span className="tag">{draft.category?.trim()}</span>
      <time dateTime={date}>
        {new Date(date + "T12:00:00Z").toLocaleDateString("pt-BR", {
          dateStyle: article ? "long" : "medium",
          timeZone: "UTC",
        })}
      </time>
    </div>
  );
  const image = cover ? (
    <Image
      unoptimized
      width={1440}
      height={960}
      loading="eager"
      src={cover}
      alt={draft.alt || ""}
    />
  ) : (
    <div className="placeholder">Imagem de capa</div>
  );
  const credit = draft.credit?.trim() ? "Foto: " + draft.credit.trim() : "";
  const source = draft.source?.trim();
  const Heading = home ? "h3" : "h2";
  if (!article)
    return (
      <div className={home ? "container journal-layout" : "container"}>
        <div
          className={home ? "featured-story" : "featured-story blog-feature"}
        >
          <div className={home ? "journal-photo" : "blog-photo"}>
            {image}
            {credit && <span className="photo-credit">{credit}</span>}
          </div>
          <div className={home ? "journal-story-copy" : "blog-story-copy"}>
            {meta}
            <Heading>{title}</Heading>
            <p>{summary}</p>
            {!home && <span className="story-source">Fonte: {source}</span>}
            <span className="story-footer">
              <span>Ler notícia</span>
            </span>
          </div>
        </div>
      </div>
    );
  return (
    <article className="article-page">
      <div className="container">
        <header className="article-heading">
          {meta}
          <h1>{title}</h1>
          <p>{summary}</p>
          <div className="article-byline">
            <span>Fonte: {source}</span>
            <span>{draft.byline?.trim()}</span>
          </div>
        </header>
        <figure className="article-photo">
          {image}
          <figcaption>{credit}</figcaption>
        </figure>
        <div className="article-body">
          {draft.body
            ?.trim()
            .split(/\r?\n+/)
            .map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          {/^https:\/\//i.test(draft.sourceUrl?.trim()) && (
            <aside className="source-box">
              <span className="field-label">Leia na fonte</span>
              <span className="text-link">{source}</span>
            </aside>
          )}
          <span className="back-link article-back">Todas as publicações</span>
        </div>
      </div>
    </article>
  );
}

export default function Preview({
  draft,
  cover,
  editing,
}: Props & { editing: boolean }) {
  const [view, setView] = useState<View>("Matéria");
  const [dark, setDark] = useState(false);
  const [body, setBody] = useState<HTMLElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (body)
      body.ownerDocument.documentElement.dataset.theme = dark
        ? "dark"
        : "light";
  }, [body, dark]);
  useEffect(() => {
    body?.ownerDocument.defaultView?.scrollTo(0, 0);
  }, [body, view]);

  const icon =
    "grid size-11 shrink-0 place-items-center rounded-lg hover:bg-secondary";
  const panel = (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border bg-card">
      <div className="flex items-center justify-between gap-1 px-2 py-1">
        <div className="flex min-w-0 items-center gap-2 pl-1 text-sm font-medium">
          <span className="size-2 rounded-full bg-emerald-400" />
          Prévia do portal
        </div>
        <div className="flex">
          <button
            type="button"
            aria-label={dark ? "Tema claro" : "Tema escuro"}
            className={icon}
            onClick={() => setDark(!dark)}
          >
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          {expanded ? (
            <button
              type="button"
              className={icon}
              aria-label="Voltar ao editor"
              onClick={() => dialog.current?.close()}
            >
              <X size={20} />
            </button>
          ) : (
            <button
              type="button"
              className={icon}
              aria-label="Ampliar prévia"
              onClick={open}
            >
              <Maximize2 size={18} />
            </button>
          )}
        </div>
      </div>
      <div className="grid grid-cols-3 gap-1 px-2 pb-2">
        {(["Matéria", "Blog", "Início"] as const).map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={view === name}
            className="min-h-11 rounded-lg text-sm aria-pressed:bg-secondary aria-pressed:font-semibold"
            onClick={() => setView(name)}
          >
            {name}
          </button>
        ))}
      </div>
      {/* Only fixed markup loads in the frame. Draft text stays in React, with no scripts or navigation. */}
      <iframe
        title="Aparência da notícia no portal"
        sandbox="allow-same-origin"
        srcDoc={frameHtml}
        onLoad={(e) => setBody(e.currentTarget.contentDocument?.body ?? null)}
        className="min-h-0 w-full grow border-0 bg-white"
      />
      {body &&
        createPortal(<Content draft={draft} cover={cover} view={view} />, body)}
    </div>
  );
  function open() {
    setBody(null);
    setExpanded(true);
    dialog.current?.showModal();
  }
  return (
    <>
      <div className="hidden xl:col-start-2 xl:row-start-2 xl:sticky xl:top-20 xl:block xl:h-[calc(100dvh-6rem)] xl:self-start">
        {!expanded && panel}
      </div>
      <div className="sticky top-14 z-20 row-start-1 -my-1 flex items-center justify-between gap-2 bg-background py-2 xl:static xl:col-span-2">
        <h1 className="text-lg font-semibold sm:text-2xl">
          {editing ? "Editar notícia" : "Nova notícia"}
        </h1>
        <button
          type="button"
          onClick={open}
          className="min-h-11 rounded-xl border bg-secondary px-3 text-sm font-medium xl:hidden"
        >
          Ver prévia
        </button>
      </div>
      <dialog
        ref={dialog}
        aria-label="Prévia da notícia"
        onClose={() => {
          setExpanded(false);
          setBody(null);
        }}
        className="fixed inset-0 m-auto h-dvh max-h-dvh w-screen max-w-none bg-background p-0 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-foreground backdrop:bg-black/70 sm:h-[94dvh] sm:w-[94vw] sm:rounded-xl"
      >
        {expanded && panel}
      </dialog>
    </>
  );
}
