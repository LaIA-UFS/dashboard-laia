"use client";
import { useState } from "react";

export default function CopyPix({ value }: { value: string }) {
  const [status, setStatus] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setStatus("Chave copiada. Cole no aplicativo do seu banco.");
    } catch {
      setStatus("Selecione a chave acima e escolha Copiar.");
    }
  }
  return <>
    <p className="select-all break-all rounded-xl border p-4 font-mono">{value}</p>
    <button type="button" className="w-full rounded-xl bg-violet-700 p-3 font-semibold text-white" onClick={copy}>Copiar chave Pix</button>
    <p role="status" className="text-sm">{status}</p>
  </>;
}
