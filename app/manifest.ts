import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "LaIAMAP",
    short_name: "LaIAMAP",
    lang: "pt-BR",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#10101b",
    theme_color: "#10101b",
    icons: [192, 512]
      .map((size) => ({
        src: "/laia-" + size + ".png",
        sizes: size + "x" + size,
        type: "image/png",
        purpose: "any",
      }))
      .concat([
        {
          src: "/laia-512.png",
          sizes: "512x512",
          type: "image/png",
          purpose: "maskable",
        },
      ]) as MetadataRoute.Manifest["icons"],
  };
}
