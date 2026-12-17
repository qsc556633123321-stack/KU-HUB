# KUHUB V4.1

KUHUB 是 KU 品牌的產品、遊戲、工具與下載入口。V4.1 提供資料庫驅動的首頁、公開目錄、下載中心和管理後台。公開內容在發布後即可更新。

## Windows 本機預覽

安裝 Node.js 24，在 Repository 根目錄執行：

```powershell
npm ci
npm run preview:local
```

腳本啟動獨立的 PostgreSQL 17 和 Next.js，使用 `.kuhub-preview` 保存本機資料。公網站在 <http://127.0.0.1:32141/>，管理登入在 <http://127.0.0.1:32141/admin>。停用預覽通過啟動終端的 Ctrl+C。

在相同工作目錄的另一個終端，使用你的電子郵件建立初始 Owner，依提示輸入至少 14 字元的密碼：

```powershell
node --env-file=.kuhub-preview/runtime.env node_modules/tsx/dist/cli.mjs scripts/owner.ts init you@example.com
```

重設密碼時將 `init` 改成 `reset`，舊有工作階段將失效。預覽沒有預設管理員帳號。

## Ubuntu、Docker 和 Coolify

複製 `.env.example`，設定獨立的 KUHUB PostgreSQL。Docker Compose 使用獨立 DB 和媒體卷。線上部署使用 Dockerfile 的 `runtime` 目標提供流量，使用 `migration` 目標執行一次性遷移和首次資料匯入。 [部署流程](docs/V4.1_DEPLOYMENT.md) · [備份與還原](docs/V4.1_BACKUP_RESTORE.md) · [回滾](docs/V4.1_ROLLBACK.md)

## 測試

```powershell
npm run typecheck
npm run lint
npm test
npm run build
npm run test:local
npm run test:backup
```

`test:local` 需要本機預覽的隔離 PostgreSQL，建立及移除獨立 QA 資料庫並執行真實 PostgreSQL 測試和 Playwright。Windows 使用本機 Edge，其餘平台先安裝 Playwright Chromium。 `test:backup` 建立隔離的冷備份測試叢集。

## 專案資料

`data/projects.json` 與 `data/announcements.json` 是遷移來源。使用 `npm run db:migrate` 和 `npm run db:import` 執行遷移及匯入。在管理後台修改資料即可發布。既有 `project.html?id=<ID>` 連結保留，公開資料庫暫時無法使用時 API 回傳 503。

- [開發報告](docs/V4.1_DEVELOPMENT_REPORT.md) · [驗收紀錄](docs/V4.1_TEST_RESULTS.md) · [進度](docs/V4.1_PROGRESS.md)
- [平台架構](docs/V4.1_ARCHITECTURE.md) · [資料庫](docs/V4.1_DATABASE.md) · [ERD](docs/V4.1_ERD.md) · [API](docs/V4.1_API_CONTRACT.md)
- [管理操作](docs/V4.1_ADMIN_GUIDE.md) · [發布系統](docs/V4.1_RELEASE_SYSTEM.md) · [儲存](docs/V4.1_STORAGE.md)
- [資安審查](docs/V4.1_SECURITY_REVIEW.md) · [KU ID 接續](docs/V4.2_KU_ID_READINESS.md)
