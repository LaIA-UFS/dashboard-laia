export function privatePath(path) {
  return /^(?:db|private|backups|exports|uploads|public\/members)(?:\/|$)/i.test(
    path.replaceAll("\\", "/").replace(/^\.\//, ""),
  );
}
