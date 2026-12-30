import { createHash } from "node:crypto";

export type Fee = { firstName: string; month: string; pix: string };

export function pixCode(key: string) {
  return createHash("sha256").update("laia-pix:" + key).digest("hex");
}

export const paidButton = "Já efetuei o pagamento";
const purpose = "A contribuição financia exclusivamente a manutenção e as atividades da Liga. Qualquer membro pode solicitar uma auditoria dos gastos.";
const proof = "Após o Pix, envie o comprovante ao diretor de Finanças.";
const notice = "Este link é pessoal. Não encaminhe este e-mail.";
const escape = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

export function feeText({ firstName, month, pix }: Fee, base: string) {
  return [
    "Olá, " + firstName + "!",
    "Contribuição mensal da LaIA • " + month + " • R$ 3,50",
    "Chave Pix (aleatória)\n" + pix,
    "Copiar chave Pix: " + base + "/contribuicao/pix/" + pixCode(pix),
    proof,
    "Já pagou? Use o botão abaixo para registrar sua declaração de pagamento na planilha da Liga.",
    purpose, notice,
  ].join("\n\n");
}

// No scripts or remote images. Keep key and confirmation usable in plain text too.
export function feeHtml(fee: Fee, base: string, path: string) {
  if (!/^\/contribuicao#(?:previa|\d{4}-(?:0[1-9]|1[0-2])\.[a-f0-9]{64})$/.test(path))
    throw Error("Referência inválida");
  const copy = escape(base + "/contribuicao/pix/" + pixCode(fee.pix));
  const confirm = escape(base + path);
  return `<div lang="pt-BR" style="background:#efeff7;padding:20px 8px;font-family:Arial,Helvetica,sans-serif;color:#202039">
  <div style="display:none;max-height:0;overflow:hidden">Contribuição de ${escape(fee.month)} · R$ 3,50. Acesse a chave Pix e registre seu pagamento.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" align="center" bgcolor="#ffffff" style="max-width:552px;margin:auto;border-radius:18px;border:1px solid #dedfee;overflow:hidden">
    <tr><td bgcolor="#19182f" style="border-radius:17px 17px 0 0;padding:22px 24px;color:#ffffff">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
        <td style="font-size:25px;font-weight:700;letter-spacing:-1px;color:#fff">LaIA<span style="color:#bbadff">MAP</span></td>
        <td align="right" style="color:#d5cef9;font-size:12px">Diretoria de Finanças</td>
      </tr></table>
    </td></tr>
    <tr><td style="padding:26px 24px 22px;font-size:15px;line-height:23px">
      <p style="margin:0 0 10px">Olá, ${escape(fee.firstName)}!</p>
      <h1 style="font-size:24px;line-height:30px;letter-spacing:-.6px;margin:0 0 18px;color:#19182f">Contribuição mensal da LaIA</h1>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#f1efff" style="border-radius:14px;border:1px solid #ded9ff">
        <tr><td style="padding:18px 16px">
          <div style="font-size:14px;color:#51448c;font-weight:600">${escape(fee.month)}</div>
          <div style="font-size:36px;line-height:46px;font-weight:bold;color:#281957;letter-spacing:-1px">R$ 3,50</div>
          <div style="border-top:1px solid #d7d2f1;margin:14px 0 5px;padding-top:13px;font-size:13px;color:#51448c;font-weight:bold">Chave Pix aleatória</div>
          <div style="color:#201844;font:15px/22px Consolas,monospace;word-break:break-all;user-select:all">${escape(fee.pix)}</div>
          <a href="${copy}" style="display:block;text-align:center;margin-top:16px;padding:13px 8px;background:#5534c7;color:#fff;text-decoration:none;border-radius:9px;font-size:15px;font-weight:bold">Copiar chave Pix</a>
          <div style="margin-top:7px;text-align:center;font-size:12px;line-height:18px;color:#575273">Abra o LaIAMAP para copiar a chave.</div>
        </td></tr>
      </table>
      <p style="margin:18px 0 22px">${proof}</p>
      <div style="border-top:1px solid #e5e5ef;padding-top:20px;font-size:18px;font-weight:bold">Já pagou?</div>
      <p style="margin:6px 0 14px">Registre sua declaração de pagamento na planilha da Liga. O botão abaixo não faz uma nova cobrança.</p>
      <a href="${confirm}" style="display:block;border:1px solid #6343cd;border-radius:9px;color:#492db0;background:#fff;font-size:15px;font-weight:bold;text-align:center;padding:12px 8px;text-decoration:none">${paidButton}</a>
      <p style="font-size:12px;line-height:18px;color:#605e78;text-align:center;margin:10px 0 0">${notice}</p>
    </td></tr>
    <tr><td bgcolor="#f8f8fc" style="border-radius:0 0 17px 17px;padding:20px 24px;border-top:1px solid #e5e5ef;color:#52516b;font-size:13px;line-height:20px">
      <strong style="color:#323049">Transparência</strong><br>${purpose}
      <p style="margin:14px 0 0;color:#323049"><strong>LaIA · UFS</strong><br>Liga Acadêmica de Inteligência Artificial</p>
    </td></tr>
  </table>
</div>`;
}
