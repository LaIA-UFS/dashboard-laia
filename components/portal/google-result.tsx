import { useSearchParams } from "next/navigation";
export function GoogleResult() {
  const result = useSearchParams().get("google");
  if (!result) return null;
  return (
    <p role="status">
      {result === "ok"
        ? "Conta Google vinculada."
        : result === "config"
          ? "A configuração OAuth do Google está incompleta."
          : "Não foi possível conectar. Confira a conta e as permissões no Google."}
    </p>
  );
}
