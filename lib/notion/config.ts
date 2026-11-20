export function getNotionConfig(env: NodeJS.ProcessEnv = process.env) {
  return {
    token: env.NOTION_TOKEN?.trim() || "",
    members: env.NOTION_MEMBERS_DATA_SOURCE_ID?.trim() || "",
    projects: env.NOTION_PROJECTS_DATA_SOURCE_ID?.trim() || "",
  };
}
