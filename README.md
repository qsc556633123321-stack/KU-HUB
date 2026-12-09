# KUHUB V4.0

KUHUB 是公開的科技產品與專案平台。V4.0 以 Next.js App Router 與 TypeScript 提供首頁、產品和專案目錄、Labs、開發動態、服務狀態及公開 API。公開目錄延續 V3.0 的資料與專案 ID。KU AI 提供整合狀態與頁面資訊，助理服務目前尚未接入。

## 本機啟動

使用 Node.js 24 與 npm。在 Repository 根目錄執行：

```sh
npm ci
npm run dev -- --hostname 127.0.0.1
```

開啟 <http://127.0.0.1:3000/>。若本機 3000 埠已被占用，啟動時另加 `--port 3100`。開發與建置均可在沒有資料庫、Discord 或 AI 憑證的環境啟動。

## 驗證與建置

```sh
npm run typecheck
npm run lint
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

正式容器以 Next.js standalone 輸出啟動，詳細步驟見 [部署手冊](docs/V4_DEPLOYMENT.md)。本版在 `codex/kuhub-v4.0` 分支交付，正式流量切換需另行核准。

## 公開內容

編輯 `data/projects.json` 更新專案、產品、Labs 和更新紀錄。資料由伺服器驗證後供頁面和 API 共用，資料變更需重建。提交前請確認資料均獲准公開，並保留既有專案 ID。舊版 `project.html?id=<專案 ID>` 導向 V4 專案詳情頁。

EventFlow 與 KUHUB 分開管理版本及部署。V4 目錄中的 EventFlow 版本為公開健康端點已回報的 V3.0.0。EventFlow 的 [正式入口](https://eventflow.kuhub.net/) 與 [健康探測](https://eventflow.kuhub.net/api/health) 由既有服務提供。

## 文件

- [系統藍圖](docs/V4_SYSTEM_BLUEPRINT.md)與[架構](docs/V4_ARCHITECTURE.md)
- [資料模型](docs/V4_DATA_MODEL.md)與 [API 契約](docs/V4_API_CONTRACT.md)
- [介面規範](docs/V4_UI_UX_GUIDELINES.md)與[驗收計畫](docs/V4_TEST_PLAN.md)
- [Kuro AI 整合](docs/V4_AI_INTEGRATION.md)與[部署及回滾](docs/V4_DEPLOYMENT.md)

- [安全審查](docs/V4_SECURITY_REVIEW.md)與[開發驗收報告](docs/V4_DEVELOPMENT_REPORT.md)
