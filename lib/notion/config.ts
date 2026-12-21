export function getNotionConfig(env: NodeJS.ProcessEnv = process.env) {
  if (env.VERCEL_ENV === "preview") return { token: "", members: "", projects: "" };
  return {
    token: env.NOTION_TOKEN?.trim() || "",
    members: env.NOTION_MEMBERS_DATA_SOURCE_ID?.trim() || "",
    projects: env.NOTION_PROJECTS_DATA_SOURCE_ID?.trim() || "",
  };
}
