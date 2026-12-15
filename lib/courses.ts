import catalog from "./forms/ufs-courses.json" with { type: "json" };
const key = (v: string) =>
  v
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
const names = new Map(catalog.courses.map(([name]) => [key(name), name]));
const suffixes = new Set([
  ...catalog.courses.flatMap(([, city, mode]) => [key(city), key(mode)]),
  "a distancia",
  "ensino a distancia",
  "educacao a distancia",
  "semipresencial",
  "hibrido",
  "online",
  "ead",
  "presencial",
  "sao cristovao/se",
  "campus prof. jose aloisio de campos",
]);
export function courseName(raw?: string | null) {
  let name = (raw ?? "").trim().replace(/\s+/g, " ");
  while (name) {
    const match = names.get(key(name));
    if (match) return match;
    const part = name.match(/(?:\s*[-–—·•|,/(]\s*)([^–—·•|,/()\-]+)\)?$/);
    if (!part) break;
    const token = key(part[1])
      .replace(/^campus (?:de |do |da )?/, "")
      .replace(/\s+se$/, "");
    if (!suffixes.has(token) && !suffixes.has(key(part[1])) && token !== "se")
      break;
    name = name.slice(0, part.index).trim();
  }
  if (!name) return null;
  return name
    .toLowerCase()
    .replace(/\p{L}+/gu, (w, i) =>
      i && /^(?:e|d[ao]s?|de|em|para)$/.test(w)
        ? w
        : w[0].toUpperCase() + w.slice(1),
    );
}
export function courseCounts(members: { curso: string | null }[]) {
  const counts = new Map<string, { Curso: string; Quantidade: number }>();
  for (const { curso } of members) {
    const label = courseName(curso) ?? "Não informado";
    const id = key(label),
      group = counts.get(id) ?? { Curso: label, Quantidade: 0 };
    group.Quantidade++;
    counts.set(id, group);
  }
  return [...counts.values()].sort((a, b) => b.Quantidade - a.Quantidade);
}
