import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { current, check, audit, reveal } from "./accounts.ts";
import { transact } from "./store.ts";
import { ADMIN_EMAIL } from "../auth/credentials.ts";

export function exportAccess(sid: string) {
  return transact(async (s) => {
    const actor = current(s, sid);
    check(actor.id === "root" && actor.role === "EXECUTIVE");
    const users = Object.values(s.users)
      .filter((u) => u.status === "ACTIVE" && u.pending)
      .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    check(users.length, "Nenhuma senha pendente.");
    const doc = await PDFDocument.create(),
      form = doc.getForm();
    const bold = await doc.embedFont(StandardFonts.HelveticaBold);
    const navy = rgb(0.09, 0.08, 0.19),
      purple = rgb(0.32, 0.22, 0.78);
    for (let offset = 0; offset < users.length; offset += 6) {
      const page = doc.addPage([595, 842]);
      page.drawRectangle({
        x: 0,
        y: 740,
        width: 595,
        height: 102,
        color: navy,
      });
      page.drawText("LaIAMAP   /   Acessos individuais", {
        x: 32,
        y: 790,
        size: 21,
        font: bold,
        color: rgb(1, 1, 1),
      });
      page.drawText(
        "Diretoria Executiva    |    Confidencial    |    Página " +
          (offset / 6 + 1),
        { x: 32, y: 763, size: 11, color: rgb(0.8, 0.8, 1) },
      );
      page.drawText(
        "Clique no campo e use Ctrl+A e Ctrl+C para copiar. Entregue cada senha apenas ao titular.",
        { x: 32, y: 713, size: 10 },
      );
      users.slice(offset, offset + 6).forEach((u, i) => {
        const y = 675 - 109 * i;
        const name =
          u.name +
          "   /   " +
          u.position +
          "   /   " +
          (u.teams.join(", ") || "Sem diretoria");
        page.drawText(name, {
          x: 32,
          y,
          size: Math.min(12, 525 / bold.widthOfTextAtSize(name, 1)),
          font: bold,
          color: navy,
        });
        const password = reveal(u);
        audit(s, actor.id, u.id, "Retirada única em PDF");
        for (const [label, x, width, value] of [
          ["E-mail institucional", 32, 202, ADMIN_EMAIL],
          ["Senha individual", 250, 313, password],
        ] as const) {
          page.drawText(label, { x, y: y - 21, size: 10, color: purple });
          const field = form.createTextField("campo_" + x + "_" + (offset + i));
          field.setText(value);
          field.addToPage(page, {
            x,
            y: y - 59,
            width,
            height: 30,
            borderWidth: 0,
            backgroundColor: rgb(0.94, 0.93, 1),
            textColor: navy,
          });
          field.setFontSize(
            Math.min(12, Math.floor((width - 10) / value.length)),
          );
        }
      });
    }
    return doc.save();
  });
}
