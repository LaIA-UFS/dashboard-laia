/** @type {import('next').NextConfig} */
const nextConfig = {
  async headers() {
    return [{source:"/:path*",headers:[{key:"X-Robots-Tag",value:"noindex, nofollow, noarchive, nosnippet, noimageindex"},{key:"Referrer-Policy",value:"no-referrer"},{key:"X-Content-Type-Options",value:"nosniff"}]}, { source: "/formulario/:path*", headers: [
      { key: "Cache-Control", value: "private, no-store" },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Robots-Tag", value: "noindex, nofollow" },
    ] }];
  },
  images: {
    unoptimized: true,
  },
}

export default nextConfig
