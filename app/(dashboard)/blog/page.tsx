import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { canPublishNews } from "@/lib/portal/model";
import { newsList } from "@/lib/portal/news";
import Editor from "./editor";

export default async function Blog() {
  const {user, trial} = await requireUser();
  if (trial || !canPublishNews(user)) redirect("/tarefas");
  return <Editor initial={await newsList()} />;
}
