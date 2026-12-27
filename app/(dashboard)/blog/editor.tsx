"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import type { News } from "@/lib/portal/news";

const fields = [
  ["title","Título",140], ["summary","Resumo do destaque",340],
  ["body","Texto da notícia",30000], ["category","Categoria",40],
  ["byline","Assinatura pública",90], ["source","Fonte",100],
  ["sourceUrl","Link da fonte (opcional)",600], ["alt","Descrição da imagem",220],
  ["credit","Crédito da foto",100],
] as const;
const defaults = { category:"Institucional", byline:"Comunicação da LaIA", source:"LaIA" };
const button = "rounded-xl bg-secondary px-4 py-3 text-sm font-medium hover:brightness-125 disabled:opacity-50";
const primary = button.replace("bg-secondary","bg-primary text-white");
const site = "https://laia-portal.vercel.app/#/blog";

export default function Editor({initial}:{initial:News[]}) {
  const [list,setList] = useState(initial);
  const [editing,setEditing] = useState<News|null>(null);
  const [draft,setDraft] = useState<Record<string,string>|null>(null);
  const [message,setMessage] = useState("");
  const [busy,setBusy] = useState(false);
  const [preview,setPreview] = useState("");
  useEffect(() => () => { if(preview.startsWith("blob:")) URL.revokeObjectURL(preview); },[preview]);

  async function edit(item:News) {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/noticias?body="+item.id+"&v="+item.revision,{cache:"no-store"});
      if(!response.ok) throw Error();
      setDraft({...item, body:await response.json()});
      setEditing(item);
      setPreview("/api/noticias?cover="+item.id+"&v="+item.revision);
    } catch { setMessage("Não foi possível abrir a notícia. Recarregue a página."); }
    finally { setBusy(false); }
  }

  function close() {
    setEditing(null);
    setDraft(null);
    setPreview("");
  }

  async function submit(form:FormData, item:News|null, remove=false) {
    if(busy || !confirm(remove ? "Retirar e excluir definitivamente a notícia “"+item?.title+"” e sua capa?" :
      "Publicar este conteúdo no site oficial da LaIA? Todos poderão vê-lo.")) return;
    setBusy(true);
    setMessage("");
    form.set("action",remove?"remove":item?"update":"publish");
    if(item) {
      form.set("id",item.id);
      form.set("revision",item.revision);
    }
    try {
      const response = await fetch("/api/blog",{method:"POST",body:form});
      const data = await response.json();
      if(!response.ok) {setMessage(data.error || "Não foi possível salvar."); return;}
      setList(data);
      close();
      setMessage(remove?"Notícia retirada.":"Notícia publicada. O site será atualizado em instantes.");
    } catch { setMessage("Sem confirmação do servidor. Verifique o blog antes de reenviar."); }
    finally { setBusy(false); }
  }

  return <div className="mx-auto max-w-6xl space-y-5">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h1 className="text-2xl font-semibold">{draft ? editing ? "Editar notícia":"Nova notícia":"Blog da LaIA"}</h1>
        <a href={site} target="_blank" rel="noreferrer" className="text-sm text-muted-foreground underline">Ver blog no site oficial ↗</a></div>
      {!draft && <button disabled={busy} className={primary} onClick={()=>{setDraft(defaults);setMessage("");}}>+ Nova notícia</button>}
    </header>
    {!draft ? <section className="divide-y rounded-2xl border bg-card p-5">
      {!list.length && <p>As notícias publicadas pelo LaIAMAP aparecerão aqui.</p>}
      {list.map(item=><div key={item.id} className="flex flex-wrap items-center gap-3 py-4">
        <div className="min-w-0 flex-1 basis-56"><small className="text-muted-foreground">{item.category} · {item.date.split("-").reverse().join("/")}</small>
          <a className="block font-semibold wrap-anywhere hover:underline" href={site+"/"+item.id} target="_blank" rel="noreferrer">{item.title}</a></div>
        <button disabled={busy} className={button} onClick={()=>edit(item)}>Editar</button>
        <button disabled={busy} className={button+" text-rose-300"} onClick={()=>submit(new FormData(),item,true)}>Retirar do ar</button>
      </div>)}
    </section> :
    <form onSubmit={event=>{event.preventDefault();void submit(new FormData(event.currentTarget),editing);}}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <fieldset disabled={busy} className="grid min-w-0 gap-4 rounded-2xl border bg-card p-5 sm:grid-cols-2">
          {fields.map(([name,label,maxLength])=>{
            const props = {name, maxLength, required:name!=="sourceUrl", value:draft[name]??"",
              onChange:(e:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>setDraft({...draft,[name]:e.target.value}),
              className:"mt-1.5 w-full rounded-lg border bg-background p-3 text-base"};
            return <label className={maxLength>=140?"sm:col-span-2":""} key={name}>{label}
              {name==="body"||name==="summary"?<textarea {...props} rows={name==="body"?10:3}/>:<input {...props} type={name==="sourceUrl"?"url":"text"}/>}</label>;
          })}
          <label className="sm:col-span-2">Capa {editing?"(deixe em branco para manter a atual)":""}
            <input className="my-2 block w-full text-sm file:mr-2 file:rounded-lg file:bg-secondary file:p-3" name="cover" type="file" required={!editing} accept="image/jpeg,image/png,image/webp"
              onChange={e=>{const file=e.target.files?.[0];setPreview(file?URL.createObjectURL(file):editing?"/api/noticias?cover="+editing.id:"");}}/>
            <small>JPG, PNG ou WebP de até 4 MB. Use uma foto autorizada.</small></label>
        </fieldset>
        <aside className="min-w-0 self-start space-y-3 rounded-2xl border bg-card p-5 wrap-anywhere lg:sticky lg:top-5 lg:max-h-[85vh] lg:overflow-auto">
          <p className="text-sm text-muted-foreground">Prévia · {draft.category}</p>
          <h2 className="text-2xl font-semibold">{draft.title||"Título da notícia"}</h2>
          <p>{draft.summary}</p><small>{draft.byline}</small>
          {preview && <figure><Image unoptimized width={1440} height={960} className="h-auto w-full rounded-xl" src={preview} alt={draft.alt||""}/><figcaption className="text-sm text-muted-foreground">{draft.credit}</figcaption></figure>}
          <p className="whitespace-pre-wrap">{draft.body}</p><small>Fonte: {draft.source}</small>
        </aside>
      </div>
      <div className="mt-4 flex flex-wrap justify-end gap-3">
        <button type="button" disabled={busy} className={button} onClick={()=>{if(confirm("Descartar as alterações?")){close();setMessage("");}}}>Cancelar</button>
        <button disabled={busy} className={primary}>{busy?"Salvando…":editing?"Publicar alterações":"Publicar no site"}</button>
      </div>
    </form>}
    <p role="status">{message}</p>
  </div>;
}
