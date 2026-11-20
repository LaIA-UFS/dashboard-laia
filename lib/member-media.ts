import type { Member } from "@/lib/types";

export function getMemberPhoto(member: Pick<Member, "nome" | "nomeOriginal" | "notionId">, size: "thumbnail" | "profile" = "profile") {
  const id=member.notionId?.replaceAll("-","").toLowerCase();
  return id && /^[0-9a-f]{32}$/.test(id) ? "/api/avatar?id="+id+"&size="+size : "/placeholder-user.jpg";
}
