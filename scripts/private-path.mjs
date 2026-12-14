export function privatePath(path) {
  return /^(?:db|private|public\/members)(?:\/|$)/i.test(
    path.replaceAll("\\", "/").replace(/^\.\//, ""),
  );
}
