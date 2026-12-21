"use client";

import { useEffect, useRef, useState } from "react";

// The model runs in an opaque sandbox. The dashboard never grants the
// transcription runtime its cookies, a meeting ID or access to the parent DOM.
const workspace = `<!doctype html><html lang="pt-BR"><meta charset="utf-8">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'wasm-unsafe-eval' https://cdn.jsdelivr.net; style-src 'unsafe-inline'; connect-src https://cdn.jsdelivr.net https://huggingface.co https://*.huggingface.co https://*.hf.co; worker-src blob:">
<style>body{margin:0;color:#d6d4ef;font:14px/1.5 system-ui}input{width:100%;margin:8px 0}input::file-selector-button{color:white;background:#4338ca;border:0;padding:10px 14px;border-radius:8px}p{margin:0}</style>
<label>Áudio autorizado da reunião<input type="file" accept="audio/*,video/webm,video/mp4"></label>
<p role="status">O modelo será baixado ao selecionar o arquivo.</p>
<script type="module">
const file = document.querySelector("input"), status = document.querySelector("p");
file.onchange = async () => {
  const audio = file.files[0];
  if (!audio) return;
  file.disabled = true;
  try {
    status.textContent = "Carregando Whisper…";
    const {pipeline,env} = await import("https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js");
    env.allowLocalModels = false;
    env.useBrowserCache = false;
    env.backends.onnx.wasm.numThreads = 1;
    env.backends.onnx.wasm.proxy = false;
    const transcribe = await pipeline("automatic-speech-recognition","onnx-community/whisper-tiny",{device:"wasm",dtype:"q8"});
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
    parent.postMessage({transcript:parts.join(" ")}, "*");
    status.textContent = "Revise o texto antes de enviar.";
    await transcribe.dispose();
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
      className="w-full border-0" height={150} srcDoc={workspace} />}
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
