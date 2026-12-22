import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { letterhead } from "./letterhead.ts";
import type { Meeting } from "./model.ts";

// An extractive draft keeps the wording of proposals and votes, including negations.
export function excerpts(lines: string[]) {
  const seen = new Set<string>();
  const parts: { text: string; score: number; index: number }[] = [];
  for (const line of lines) {
    for (const raw of line.split(/(?<=[.!?])\s+|\n+/)) {
      const text = raw.trim().replace(/\s+/g, " ");
      const key = text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      if (!text || seen.has(key) || /^((bom dia|boa (tarde|noite)|obrigad[oa]|sim|nao|ok|tchau|oi|certo|ta bom)[!., ]*)+$/.test(key)) continue;
      seen.add(key);
      const decision = /\b(decidi|decidim|aprov|reprov|adiad|votac|consenso|deliber|definid|combinad|acordad|fica responsavel|ficou responsavel|ficou de|encaminha|prazo|ate (o dia|sexta|segunda)|pendenc|cancelad)/.test(key);
      const topic = /\b(pauta|assunto|propost|projeto|planejamento|apresent|discut|reuniao|orcamento|diretoria|cronograma|tarefas|proximo ponto|proximos passos)/.test(key);
      if (!decision && !topic && text.length < 28) continue;
      parts.push({ text: text.slice(0,650) + (text.length > 650 ? "…" : ""),
        score: (decision ? 8 : 0) + (topic ? 4 : 0) + Math.min(text.length,180)/180, index: parts.length });
    }
  }
  const selected = new Set<typeof parts[number]>();
  const best = (items: typeof parts) => items.sort((a,b) => b.score - a.score || a.index - b.index);
  const size = Math.max(1, Math.ceil(parts.length / 8));
  for (let i=0; i<parts.length; i+=size) selected.add(best(parts.slice(i,i+size))[0]);
  for (const item of best([...parts])) {
    if (selected.size >= 18 || item.score < 4) break;
    selected.add(item);
  }
  return [...selected].sort((a,b) => a.index - b.index).map(x => x.text);
}

const dateFormat = (ms: number, opts: Intl.DateTimeFormatOptions) =>
  new Date(ms).toLocaleString("pt-BR", { ...opts, timeZone: "America/Maceio" });
export function attendanceList(m: Meeting) {
  const present = Object.values(m.records).filter(r => ["Presente","Presença parcial"].includes(r.status) && r.name)
    .map(r => r.name + (r.status === "Presença parcial" ? " (participação parcial)" : "")).sort((a,b) => a.localeCompare(b,"pt-BR"));
  const guests = (m.sample?.participants || []).filter(p => !m.resolved?.[p.key])
    .map(p => p.label.replace(/\s+/g, " ").trim().slice(0,120) || "Sem identificação");
  const format = new Intl.ListFormat("pt-BR");
  return (present.length ? "Constam da chamada " + format.format(present) + ". " : "Nenhum membro confirmado na chamada. ") +
    (guests.length ? "Nomes exibidos no Meet sem vínculo confirmado com membros da Liga: " + format.format(guests) + ". " : "");
}

export async function minutesPdf(m: Meeting, lines: string[], preliminary = false) {
  const quotes = excerpts(lines);
  if (!quotes.length && !(preliminary && m.sample?.participants.length)) throw Error("Transcrição insuficiente");
  const start = m.sample?.start ?? Date.parse(m.date + "T" + m.time + ":00-03:00");
  const end = m.sample?.end ?? Date.parse(m.end + ":00-03:00");
  const date = dateFormat(start, { day: "numeric", month: "long", year: "numeric" });
  const clock = (t: number) => dateFormat(t, {hour: "2-digit", minute: "2-digit"}).replace(":", "h");
  const pdf = await PDFDocument.create();
  pdf.setTitle("Minuta de ata — " + m.title);
  const bg = await pdf.embedPng(letterhead);
  const regular = await pdf.embedFont(StandardFonts.TimesRoman);
  const bold = await pdf.embedFont(StandardFonts.TimesRomanBold);
  const chars = new Set(regular.getCharacterSet());
  const clean = (s: string) => Array.from(s.normalize("NFC")).map(c => chars.has(c.codePointAt(0)!) ? c : " ").join("").replace(/\s+/g," ").trim();
  let y = 0, num = 0;
  function newPage() {
    const page = pdf.addPage([595,842]);
    page.drawImage(bg,{x:0,y:0,width:595,height:842});
    page.drawText("MINUTA PARA REVISÃO   •   " + pdf.getPageCount(),{x:395,y:56,font:bold,size:9,color:rgb(.08,.19,.47)});
    y = 762;
    return page;
  }
  let page = newPage();
  function center(value: string, x: number, size: number, font: PDFFont = bold) {
    page.drawText(value,{x:x-font.widthOfTextAtSize(value,size)/2,y,size,font});
  }
  for (const line of ["UNIVERSIDADE FEDERAL DE SERGIPE","DEPARTAMENTO DE COMPUTAÇÃO","LIGA ACADÊMICA DE INTELIGÊNCIA ARTIFICIAL","(LaIA)"]) {
    center(line,297.5,12);
    y -= 15;
  }
  function paragraph(value: string, left: number, numbered: boolean) {
    const size = 12, right = 525;
    let words: string[] = [], width = 0;
    const space = regular.widthOfTextAtSize(" ",size);
    function flush(last = false) {
      if (!words.length) return;
      if (y < 82) page = newPage();
      if (numbered) page.drawText(String(++num),{x:47,y,size:10,font:regular});
      const gap = last || words.length < 2 ? space : (right-left-width)/(words.length-1);
      let x = left;
      for (const word of words) {
        page.drawText(word,{x,y,size,font:regular});
        x += regular.widthOfTextAtSize(word,size)+gap;
      }
      words = []; width = 0; y -= 15;
    }
    for (let word of clean(value).split(" ")) {
      const measure = (v: string) => regular.widthOfTextAtSize(v,size);
      if (width + words.length*space + measure(word) > right-left) flush();
      while (measure(word) > right-left) {
        let n = 1;
        while (measure(word.slice(0,n+1)) <= right-left) n++;
        words.push(word.slice(0,n)); width = measure(words[0]); flush();
        word = word.slice(n);
      }
      words.push(word); width += measure(word);
    }
    flush(true);
  }
  y -= 44;
  paragraph("Ata da reunião “" + m.title + "” da Liga Acadêmica de Inteligência Artificial (LaIA), do Departamento de Computação do Campus São Cristóvão da Universidade Federal de Sergipe, realizada em " + date + ".", 250, false);
  y -= 24;
  paragraph("Em " + date + ", às " + clock(start) + ", realizou-se a reunião “" + m.title + "” da Liga Acadêmica de Inteligência Artificial" +
    (m.link ? ", por meio do Google Meet" : "") + ". " +
    attendanceList(m) +
    (preliminary ? "A transcrição não estava disponível para esta minuta. As pautas e deliberações aguardam registro." :
    "Registram-se, em ordem cronológica, os seguintes trechos da discussão. " +
    quotes.map((q,i) => "(" + (i+1) + ") “" + q + "”").join(" ")) +
    (m.sample ? " A sessão encerrou-se às " + clock(end) + "." : "") +
    " Esta minuta aguarda conferência pela Secretaria Geral.", 71, true);
  if (y < 148) page = newPage();
  y -= 40;
  for (const [x,label] of [[175,"Presidência"],[420,"Secretaria Geral"]] as const) {
    page.drawLine({start:{x:x-85,y},end:{x:x+85,y},thickness:.55});
    y -= 16; center(label,x,11,regular); y += 16;
  }
  return Buffer.from(await pdf.save());
}
