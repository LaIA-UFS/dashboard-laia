import { redirect } from "next/navigation";

export const metadata = { title: "Meu perfil | LaIAMAP" };

export default function Page() {
  redirect("/perfil");
}