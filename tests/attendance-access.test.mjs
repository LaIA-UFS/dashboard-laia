import assert from "node:assert/strict";
import test from "node:test";
import { canOpen, projectView } from "../lib/portal/access.ts";
import { canRecordAttendance, attendancePath } from "../lib/portal/model.ts";
import { Problem } from "../lib/portal/accounts.ts";

const president = { id: "p", name: "P", status: "ACTIVE", pending: false,
  role: "EXECUTIVE", position: "Presidente", teams: ["Exec"] };
const director = { ...president, id: "d", role: "DIRECTOR", position: "Diretor", teams: ["DHO"] };
const member = { ...director, id: "m", role: "MEMBER", position: "Membro" };
const root = { ...president, id: "root", position: "Administração" };
const state = {
  users: { root, p: president, d: director, m: member },
  teams: [], projects: [], tasks: [], messages: [], notices: [], countExcused: true,
  meetings: [{ id: "r", records: { m: { status: "Presente", request: { files: [{ id: "doc" }] } },
    d: { status: "Ausente" } } }],
  audit: [{ actor: "p", target: "m", text: "Reunião · Pendente → Presente · registro" },
    { actor: "p", target: "m", text: "Conta individual aprovada" }],
};
test("Presidência e direção de RH acessam chamada e anexos", () => {
  for (const user of [president, ...["RH", "DHO", "DOH"].map(team => ({ ...director, teams: [team] }))]) {
    assert.equal(attendancePath(user), "/frequencia");
    assert.equal(projectView(state, user, "frequencia").meetings.length, 1);
    assert.equal(canOpen(state, user, "doc").id, "doc");
  }
});
test("Outros cargos, conta compartilhada e acessos inativos ficam bloqueados", () => {
  for (const user of [root, member, { ...president, id: "root" },
    { ...president, position: "Vice-presidente" }, { ...president, position: "Secretária Geral" },
    { ...director, teams: ["Ensino"] }, { ...director, trial: true }, { ...director, pending: true },
    { ...president, status: "SUSPENDED" }, { ...president, local: true }]) {
    assert.equal(canRecordAttendance(user), false);
    assert.throws(() => projectView(state, user, "frequencia"), Problem);
    if (user.id !== member.id) assert.throws(() => canOpen(state, user, "doc"), Problem);
  }
});
test("Gestão e notificações não expõem frequência após mudança de cargo", () => {
  const vice = { ...president, position: "Vice-presidente" };
  const view = projectView(state, vice, "gestao");
  assert.deepEqual(view.meetings, []);
  assert.deepEqual(view.audit, [state.audit[1]]);
  const notices = ["freq/termo/m/5", "freq/r/m/1/m", "freq/r/p/1"].map(key => ({ user: "p", key }));
  assert.deepEqual(projectView({ ...state, notices }, vice, "notificacoes").notices, [notices[2]]);
});
test("Perfil preserva exclusivamente a própria chamada", () => {
  assert.equal(attendancePath(member), "/perfil?minhaFrequencia=1");
  assert.deepEqual(Object.keys(projectView(state, member, "individual").meetings[0].records), ["m"]);
  assert.equal(canOpen(state, member, "doc").id, "doc");
});

test("Mudança de presidente para vice revoga a sessão na sincronização", async () => {
  for (const k of Object.keys(process.env))
    if (/^(UPSTASH|KV_|VERCEL)/.test(k)) delete process.env[k];
  process.env.LAIA_DB_PATH = ":memory:";
  const { transact, readState } = await import("../lib/portal/store.ts");
  const { syncDirectory, current } = await import("../lib/portal/accounts.ts");
  await transact(s => {
    s.users.p = { ...president, email: "p@example.invalid" };
    s.sessions.p = { user: "p", expires: Date.now() + 60000 };
  });
  await syncDirectory([{ notionId: "p", "Nome Completo": "P",
    "Áreas de atuação": ["Exec"], Status: "Vice-presidente" }], []);
  const s = await readState();
  assert.equal(s.users.p.role, "EXECUTIVE");
  assert.equal(canRecordAttendance(s.users.p), false);
  assert.throws(() => current(s, "p"), Problem);
});
