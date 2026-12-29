export function privatePath(path) {
  const normalized = path.replaceAll("\\", "/").replace(/^\.\//, "");
  return (
    /^(?:db|private|backups|exports|uploads|public\/members)(?:\/|$)/i.test(normalized) ||
    /\.(?:rdb|dpapi|laia)(?:[./]|$)/i.test(normalized)
  );
}
