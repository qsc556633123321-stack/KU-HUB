# KUHUB V4.0 公開資料模型

`data/projects.json` 保留 V3 的專案資料及既有 ID。`JsonCatalogRepository` 以 Zod 驗證公開記錄，`CatalogRepository` 提供目錄讀取邊界。頁面和 API 透過同一目錄服務取得資料。

```mermaid
flowchart LR
  Approved["獲准公開的資料"] --> JSON["data/projects.json"]
  JSON --> Parse["Zod 結構、URL、日期與唯一識別碼驗證"]
  Parse --> Repo["CatalogRepository"]
  Repo --> Queries["專案、產品、Labs、統計、領域、更新"]
  Queries --> Pages["伺服器呈現頁面"]
  Queries --> API["版本化公開 API"]
```

| 欄位 | 契約 |
| --- | --- |
| `id`、`name` | 小寫英數與連字號的唯一 ID，以及非空名稱。保持 ID 穩定以相容舊連結。 |
| `category`、`status`、`type`、`domain` | 分類與狀態使用目錄列舉值。領域留空時採分類值。類型為選填。 |
| `description`、`longDescription`、`version`、`technologies` | 公開摘要、詳細文字、版本及技術組合。未知版本顯示「版本未提供」。 |
| `image`、`github`、`demo`、`links` | HTTPS 位址，排除內嵌帳密。具名 GitHub、Demo 與正式網址優先使用 `links`，已上線專案可由舊版 Demo 回退為正式入口。 |
| `visibility`、`sourceVisibility` | 專案資料只接受 `public`，已公開的舊資料可省略。原始碼狀態可為 `public`、`private` 或 `unconfirmed`。非公開原始碼的 GitHub 連結不進入輸出。 |
| `featured`、`labs`、`developmentStage` | 精選、Labs 收錄及公開開發階段。正式上線的預設階段為 `production`。 |
| `highlights`、`features`、`architecture` | 公開亮點、功能及架構說明。 |
| `screenshots`、`changelog`、`lastUpdated` | 截圖提供 HTTPS `url` 和替代文字 `alt`。更新提供 `date`、`version`、`description`，日期使用有效的 `YYYY-MM-DD`。 |

產品目錄由具正式入口的上線項目及 KU AI 整合項目衍生。KU AI 使用既有 DiscordAutoBot 專案資料並取得 `ku-ai` 產品 slug。服務可用性仍依探測狀態或整合設定呈現。首頁與 API 的統計、技術分組及推薦都以驗證後的公開資料為基礎。開發動態由有日期的更新條目及 `lastUpdated` 衍生，後者只顯示「專案資料更新」。

公開 Repository 本身可被讀取，資料必須在提交前隔離。來源可見性旗標只控制公開頁面與 API 行為，無法保護已寫入 Repository 的私人網址、憑證或內容。資料變更需重建。日後採用 CMS 或 PostgreSQL 時應先定義授權、遷移及回滾，再更換 Repository 實作。

公開開發公告存於 `data/announcements.json`，透過 `projectId` 對應已公開條目。更新 API 以 `kind` 區分 `announcement`、`release`、`catalog`。產品更新和里程碑沿用專案的 changelog。
