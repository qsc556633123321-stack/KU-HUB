export const modules = {
  products: "產品",
  homepage: "首頁",
  announcements: "公告",
  media: "媒體",
  releases: "版本",
  settings: "網站設定",
  admins: "管理員",
  audit: "稽核紀錄",
} as const;
export type Module = keyof typeof modules;
