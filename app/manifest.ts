import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "خدعة | Khed3a — تحدي الألغاز السريع",
    short_name: "خدعة",
    description:
      "ألغاز سريعة وخدع ذكية: العب لوحدك أو على نفس الجهاز من غير نت، أو تحدّ أصحابك أونلاين.",
    lang: "ar",
    dir: "rtl",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#090b14",
    theme_color: "#090b14",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "maskable",
      },
    ],
    shortcuts: [
      {
        name: "اللعب الفردي أوفلاين",
        url: "/solo",
        icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
      },
      {
        name: "نفس الجهاز",
        url: "/local",
        icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
      },
      {
        name: "العب أونلاين",
        url: "/online",
        icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
      },
    ],
  };
}
