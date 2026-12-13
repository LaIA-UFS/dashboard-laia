const colors: Record<string, string> = {
  Exec: "#b098ff",
  Ensino: "#60baff",
  Marketing: "#fc84bd",
  Pesquisa: "#58e0b0",
  Finanças: "#facc53",
  DHO: "#f68b68",
  Projetos: "#48dce8",
  Inovação: "#b2e265",
  Eventos: "#f8728a",
};
export const color = (t: string) =>
  colors[t || "Exec"] ||
  "hsl(" +
    Array.from(t).reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0) +
    " 70% 72%)";
