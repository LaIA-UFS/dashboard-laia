import { GET } from "../app/api/noticias/route.ts";
const fetchNews = query => GET(new Request("https://example.org/api/noticias"+query));
import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { transact } from "../lib/portal/store.ts";
import { canPublishNews } from "../lib/portal/model.ts";
import { writeNews, newsList, newsPart } from "../lib/portal/news.ts";
import { apiPolicy } from "../lib/auth/api-policy.ts";

for (const k of Object.keys(process.env)) if (/^(UPSTASH|KV_|VERCEL|NOTION_)/.test(k)) delete process.env[k];
process.env.LAIA_DB_PATH = ":memory:";
const member = {id:"editor",role:"MEMBER",teams:["Marketing"],status:"ACTIVE",pending:false};
test("blog: somente equipes autorizadas e contas pessoais ativas",()=>{
  assert.equal(apiPolicy("GET","/api/noticias"),"public-news");
  assert.equal(apiPolicy("POST","/api/noticias"),"deny");
  assert.equal(apiPolicy("POST","/api/blog"),"session");
  for(const role of ["DIRECTOR","MEMBER"]) assert.ok(canPublishNews({...member,role}));
  assert.ok(canPublishNews({...member,role:"EXECUTIVE",teams:["Exec"]}));
  for(const override of [{teams:["Projetos"]},{role:"DIRECTOR",teams:["RH"]},{id:"root"},{local:true},
    {trial:true},{pending:true},{detached:true},{status:"SUSPENDED"},{status:"BANNED"}])
    assert.equal(canPublishNews({...member,...override}),false);
});

test("blog: publicação isolada, edição concorrente, revogação e retirada",async()=>{
  await transact(s=>{
    s.users.editor={...s.users.root,...member};
    s.sessions.editor={user:"editor",expires:Date.now()+60000};
  });
  const form=new FormData();
  for(const [key,value] of Object.entries({action:"publish",title:"Evento",category:"Liga",summary:"Resumo",
    source:"LaIA",sourceUrl:"javascript:alert(1)",credit:"Equipe",alt:"Foto",byline:"LaIA",body:"Texto",email:"privado"})) form.set(key,value);
  const png=await sharp({create:{width:10,height:10,channels:3,background:"red"}}).png().toBuffer();
  form.set("cover",new File([png],"a.png"));
  await assert.rejects(writeNews("editor",form),{status:400});
  form.set("sourceUrl","");
  const [item]=await writeNews("editor",form);
  assert.deepEqual(await newsList(),[item]);
  const version = await (await fetchNews("?version=1")).json();
  assert.ok(version);
  const response = await fetchNews("?v="+version);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"),"*");
  assert.deepEqual(await response.json(),[item]);
  assert.equal(await (await fetchNews("?body="+item.id+"&v="+item.revision)).json(),"Texto");
  assert.equal((await fetchNews("?cover="+item.id+"&v="+item.revision)).headers.get("content-type"),"image/webp");
  assert.equal((await fetchNews("?body=state")).status,404);
  assert.ok(!JSON.stringify(item).includes("privado"));
  assert.equal(await newsPart("body",item.id),"Texto");
  assert.equal(await newsPart("body","state"),null);
  assert.equal(await newsPart("state",item.id),null);
  assert.equal((await sharp(Buffer.from(await newsPart("cover",item.id),"base64")).metadata()).format,"webp");
  form.delete("cover");
  form.set("action","update"); form.set("id",item.id); form.set("revision",item.revision);
  form.set("body","Correção");
  const [updated]=await writeNews("editor",form);
  assert.equal(await newsPart("body",item.id),"Correção");
  assert.ok(await newsPart("cover",item.id));
  form.set("action","remove");
  await assert.rejects(writeNews("editor",form),{status:409});
  form.set("revision",updated.revision);
  await transact(s=>{s.users.editor.teams=["Projetos"]});
  await assert.rejects(writeNews("editor",form),{status:403});
  await transact(s=>{s.users.editor.teams=["Exec"];s.users.editor.role="EXECUTIVE"});
  assert.deepEqual(await writeNews("editor",form),[]);
  assert.notEqual(await (await fetchNews("?version=1")).json(),version);
  assert.equal((await fetchNews("?cover="+item.id)).status,404);
  assert.equal(await newsPart("cover",item.id),null);
  assert.equal(await newsPart("body",item.id),null);
});
