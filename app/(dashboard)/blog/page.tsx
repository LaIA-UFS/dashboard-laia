import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { showBlog } from "@/lib/portal/previews";
import { newsList } from "@/lib/portal/news";
import Editor from "./editor";

export default async function Blog() {
  const {user, trial} = await requireUser();
  if (!showBlog(user)) redirect("/tarefas");
  return <Editor simulation={!!trial} initial={trial?[]:await newsList()} />;
}
