"use client";

import { useEffect, useRef, useState } from "react";

// The model runs in an opaque sandbox. The dashboard never grants the
// transcription runtime its cookies, a meeting ID or access to the parent DOM.
const workspace = `<!doctype html><html lang="pt-BR"><meta charset="utf-8">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'unsafe-inline'; connect-src blob: https://cdn.jsdelivr.net https://huggingface.co https://*.huggingface.co https://*.hf.co; worker-src blob:">
<style>body{margin:0;color:#d6d4ef;font:14px/1.5 system-ui}input{width:100%;margin:8px 0}input::file-selector-button{color:white;background:#4338ca;border:0;padding:10px 14px;border-radius:8px}p{margin:0}</style>
<button type="button">Carregar Whisper</button>
<label> Áudio autorizado da reunião<input disabled type="file" accept="audio/*,video/webm,video/mp4"></label>
<p role="status">Carregue o modelo antes de escolher o arquivo.</p>
<script type="module">
const file = document.querySelector("input"), status = document.querySelector("p"), prepare = document.querySelector("button");
let transcribe;
async function verified(name, integrity, type) {
  const base = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/";
  const response = await fetch(base + name, {integrity, credentials:"omit", redirect:"error"});
  if (!response.ok) throw Error();
  return URL.createObjectURL(new Blob([await response.arrayBuffer()], {type}));
}
prepare.onclick = async () => {
  prepare.disabled = true;
  try {
    status.textContent = "Carregando Whisper…";
    const {pipeline,env} = await import(await verified("transformers.min.js", "sha384-RdWOraTKe5MePFYkuq2G7SQ1g9bu1cR0sKmQc+GNq7zd3kcs+5Js4ZYp8uilPtq2", "text/javascript"));
    env.backends.onnx.wasm.wasmPaths = {
      mjs: await verified("ort-wasm-simd-threaded.jsep.mjs", "sha384-7GJqH5vc83Yt7VHwrMXTM8bNCrt/e/8eCtok8zlB2u5dwqmhzSakzCkQWrfYGRN4", "text/javascript"),
      wasm: await verified("ort-wasm-simd-threaded.jsep.wasm", "sha384-u/bDsx39c+wt0LbHmOCydxt4fyiig3118hQgOTfOvrfkgScM4hRo2IwTtlxyoI02", "application/wasm"),
    };
    env.allowLocalModels = false;
    env.useBrowserCache = false;
    env.backends.onnx.wasm.numThreads = 1;
    env.backends.onnx.wasm.proxy = false;
    transcribe = await pipeline("automatic-speech-recognition","onnx-community/whisper-tiny",{device:"wasm",dtype:"q8"});
    const policy = document.createElement("meta");
    policy.httpEquiv = "Content-Security-Policy";
    policy.content = "connect-src 'none'; worker-src 'none'";
    document.head.append(policy);
    prepare.hidden = true;
    file.disabled = false;
    status.textContent = "Modelo pronto. Selecione o áudio.";
  } catch {
    prepare.disabled = false;
    status.textContent = "Não foi possível carregar e verificar o modelo. Tente novamente ou cole o texto.";
  }
};
file.onchange = async () => {
  const audio = file.files[0];
  if (!audio || !transcribe || file.disabled) return;
  file.disabled = true;
  try {
    status.textContent = "Preparando áudio…";
    const context = new OfflineAudioContext(1,1,16000);
    const buffer = await context.decodeAudioData(await audio.arrayBuffer());
    const pcm = buffer.getChannelData(0);
    for(let c=1;c<buffer.numberOfChannels;c++) {
      const other=buffer.getChannelData(c);
      for(let i=0;i<pcm.length;i++) pcm[i]=(pcm[i]*c+other[i])/(c+1);
    }
    const parts = [];
    for (let start=0;start<pcm.length;start+=16000*120) {
      status.textContent = "Transcrevendo no dispositivo · " + Math.floor(100*start/pcm.length) + "%";
      const result=await transcribe(pcm.subarray(start,start+16000*120),{language:"portuguese",task:"transcribe",chunk_length_s:30,stride_length_s:5});
      parts.push(result.text);
    }
    parent.postMessage({transcript:parts.join(" ")}, "PARENT_ORIGIN");
    status.textContent = "Revise o texto antes de enviar.";
  } catch {
    status.textContent = "Não foi possível transcrever. Tente áudio MP3 ou WAV no computador, ou cole o texto abaixo.";
  } finally { file.disabled=false; file.value=""; }
};
</script></html>`;

export function LocalMinutes({ id, viewer }: { id: string; viewer: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [open, show] = useState(false), [text, edit] = useState("");
  const [status, notify] = useState(""), [busy, lock] = useState(false);
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (frame.current && event.source === frame.current.contentWindow && event.origin === "null" &&
          typeof event.data?.transcript === "string" && event.data.transcript.length <= 350000)
        edit(event.data.transcript);
    };
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, []);
  return <details onToggle={e => show(e.currentTarget.open)}>
    <summary>Gerar minuta com Whisper ou texto</summary>
    <p>Use uma gravação autorizada se o Meet não gerar a transcrição. O Whisper processa o áudio neste dispositivo. Somente o texto revisado será enviado ao LaIAMAP para montar o PDF.</p>
    {open && <iframe title="Transcrição local com Whisper" ref={frame} sandbox="allow-scripts"
      className="w-full border-0" height={150} srcDoc={workspace.replace("PARENT_ORIGIN", window.location.origin)} />}
    <label>Transcrição em português
      <textarea className="block w-full" rows={6} maxLength={350000} value={text} onChange={e=>edit(e.target.value)}
        placeholder="Confira a transcrição ou cole o texto da reunião." />
    </label>
    <button className="primary" disabled={busy || text.trim().length<20} type="button" onClick={async()=>{
      lock(true);
      try {
        const data = new FormData();
        data.set("meeting",id); data.set("viewer",viewer); data.set("transcript",text);
        const res = await fetch("/api/meet/minutes",{ method:"POST", body:data });
        if (!res.ok) throw Error();
        edit(""); notify("Minuta enviada à LaIA.");
        window.dispatchEvent(new Event("portal-refresh"));
      } catch { notify("Confira se a ata já foi enviada e se a reunião terminou. Revise o texto e tente novamente."); }
      finally { lock(false); }
    }}>{busy ? "Gerando…" : "Enviar minuta para laia@dcomp.ufs.br"}</button>
    <p role="status">{status}</p>
  </details>;
}
