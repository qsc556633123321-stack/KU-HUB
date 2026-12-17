# KUHUB V4.2.1 Release Candidate

[交付與截圖](docs/V4.2.1_DEVELOPMENT_REPORT.md) · [測試](docs/V4.2.1_TEST_RESULTS.md) · [管理員指南](docs/V4.2.1_ADMIN_GUIDE.md) · [部署前限制](docs/V4.2.1_KNOWN_ISSUES.md)

本機會員入口 /account，授權後台 /admin/access。首次管理員登入需設定 TOTP。預覽資料庫單獨運行時可用 npm run preview:web 啟動其餘服務。預覽運行期間請勿重新建置。

## V4.2.0 歷史基線

KU ID 提供會員、MFA、產品綁定及 OpenID Connect。見 [交付報告](docs/V4.2_DEVELOPMENT_REPORT.md)、[測試](docs/V4.2_TEST_RESULTS.md)、[藍圖和截圖](docs/blueprint/v4.2/evidence-index.md)、[部署檢查](docs/V4.2_DEPLOYMENT.md)。本機候選版本，未部署。

KUHUB 是 KU 品牌的產品、遊戲、工具與下載入口。V4.1 提供資料庫驅動的首頁、公開目錄、下載中心和管理後台。公開內容在發布後即可更新。

## Windows 本機預覽

安裝 Node.js 24.14 或相容新版，在 Repository 根目錄執行：

```powershell
npm ci
npm run build
npm run preview:local
```

腳本啟動獨立的 PostgreSQL 17 和 Next.js，使用 `.kuhub-preview` 保存本機資料。公網站在 <http://127.0.0.1:32200/>，管理登入在 <http://127.0.0.1:32200/admin>。停用預覽通過啟動終端的 Ctrl+C。

1. 前往 [建立帳號](http://127.0.0.1:32200/account/register)，請只用測試資料。開啟 [本機信箱](http://127.0.0.1:32204/) 重新整理，驗證後登入 [KU ID](http://127.0.0.1:32200/account)。本機信箱無密碼，僅適用單人可信環境，關閉即清空。
2. 使用 Edge 開啟 [Demo A](http://a.localhost:32202/) 與 [Demo B](http://b.localhost:32203/)。測試綁定請在 A 先建立本地測試帳號，再按 KU ID 登入。[操作說明](docs/V4.2_ACCOUNT_LINKING.md)。
3. [Discovery](http://127.0.0.1:32201/.well-known/openid-configuration) 由獨立 Provider 提供。請保留 .kuhub-preview/id.json 與 runtime42.env，禁止提交或分享。本機 PostgreSQL 使用 55445。可在預覽關閉時執行 node scripts/preview-db.mjs --check 測試啟動、遷移及正常關閉。本版使用獨立 pg42rc 與 media42，不會搬移舊版預覽資料。

在相同工作目錄的另一個終端，使用你的電子郵件建立初始 Owner，依提示輸入至少 14 字元的密碼：

```powershell
node --env-file=.kuhub-preview/runtime42.env node_modules/tsx/dist/cli.mjs scripts/owner.ts init you@example.com
```

重設密碼時將 `init` 改成 `reset`，舊有工作階段將失效。預覽沒有預設管理員帳號。

## Ubuntu、Docker 和 Coolify

V4.2 另需要 identity target 及身分環境變數，請先閱讀 [整合部署前檢查](docs/V4.2_DEPLOYMENT.md)。下列為 V4.1 基礎。複製 `.env.example`，設定獨立的 KUHUB PostgreSQL。Docker Compose 使用獨立 DB 和媒體卷。線上部署使用 Dockerfile 的 `runtime` 目標提供流量，使用 `migration` 目標執行一次性遷移和首次資料匯入。 [部署流程](docs/V4.1_DEPLOYMENT.md) · [備份與還原](docs/V4.1_BACKUP_RESTORE.md) · [回滾](docs/V4.1_ROLLBACK.md)

## 測試

```powershell
npm run typecheck
npm run lint
npm test
# 保持已建置的 preview:local 在另一終端運行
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
