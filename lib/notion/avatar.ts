import sharp from "sharp";

const cache = new Map<
  string,
  { expires: number; value: Promise<Buffer | null> }
>();

export function privateAvatar(id: string, profile: boolean) {
  const token = process.env.NOTION_TOKEN;
  if (!token || !/^[a-f0-9]{32}$/.test(id)) return null;
  const key = id + (profile ? "-profile" : "-thumb");
  const cached = cache.get(key);
  if (cached && cached.expires > Date.now()) return cached.value;
  if (cache.size >= 64) cache.delete(cache.keys().next().value!);
  const entry = {
    expires: Date.now() + 300000,
    value: load(id, token, profile).catch(() => null),
  };
  cache.set(key, entry);
  entry.value.then((bytes) => {
    if (!bytes) entry.expires = Date.now() + 15000;
  });
  return entry.value;
}

async function load(id: string, token: string, profile: boolean) {
  const options = {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  } as const;
  const getBlocks = () => fetch(
    "https://api.notion.com/v1/blocks/" + id + "/children",
    {
      ...options,
      headers: {
        Authorization: "Bearer " + token,
        "Notion-Version": "2022-06-28",
      },
    },
  );
  let blocks = await getBlocks();
  if (blocks.status === 429) {
    const retry = Math.max(1, Number(blocks.headers.get("Retry-After")) || 1);
    if (retry > 4) return null;
    await new Promise(resolve => setTimeout(resolve, retry * 1000 + Math.random() * 500));
    blocks = await getBlocks();
  }
  if (!blocks.ok) return null;
  const page = await blocks.json();
  const images = page.results?.filter((item: { type: string }) => item.type === "image");
  if (page.has_more || images?.length !== 1) return null;
  const block = images[0];
  if (
    block.type !== "image" ||
    block.image?.type !== "file" ||
    block.archived ||
    block.in_trash
  )
    return null;
  const url = new URL(block.image.file.url);
  if (
    url.origin !== "https://prod-files-secure.s3.us-west-2.amazonaws.com" ||
    url.username ||
    url.password
  )
    return null;
  const image = await fetch(url, options);
  const length = Number(image.headers.get("content-length"));
  if (
    !image.ok ||
    !(length > 0 && length <= 5_000_000) ||
    !/^image\/(jpeg|png|webp)$/i.test(image.headers.get("content-type") || "")
  )
    return null;
  const data = Buffer.from(await image.arrayBuffer());
  if (data.length !== length) return null;
  const source = sharp(data, { limitInputPixels: 25000000 });
  if (!["jpeg", "png", "webp"].includes((await source.metadata()).format))
    return null;
  return source
    .rotate()
    .resize(profile ? 640 : 128, profile ? 640 : 128, { fit: "cover" })
    .webp({ quality: 82 })
    .toBuffer();
}
