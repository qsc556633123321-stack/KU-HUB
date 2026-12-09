# KUHUB V4.0 RC 開發報告

## 基準與環境盤點

- 基準為 KUHUB V3.0 `cdcf173`。原工作樹乾淨，位於本機 main；以相同基準的 V3 分支複製到可寫工作區，再建立 `codex/kuhub-v4.0`。
- V3 為 HTML/CSS/JavaScript 靜態站。目錄來自 JSON，瀏覽器負責篩選、首頁統計及詳情，資源以內容雜湊查詢字串發布。兩個既有 SVG 保留公開路徑；舊首頁及詳情網址有內部轉址。
- 兩個正式網站首頁回傳 HTTP 200。KUHUB 公開首頁標示 V3.0。EventFlow 正式 `/api/health` 回報 `3.0.0` 且 `ok:true`，與唯讀檢查的 EventFlow `3df52b7` 相符。只更新目錄中的已驗證版本，保留 V2.9.0 紀錄。
- KU AI 唯讀盤點基準為 DiscordAutoBot `3b73691`。既有平台含 Discord 管理、網頁管理介面及領域專用 AI 功能。未找到可授權用於 KUHUB 的通用對話或任務 API。Ubuntu、VPS 規格與實際 Cloudflare/Coolify 規則來自提供的環境描述，未登入正式控制面核驗。

## 架構與交付

V4 為 Next.js App Router、React、TypeScript strict、Zod 及共用 CSS tokens 的模組化單體。伺服器目錄服務透過 Repository 介面讀取公開 JSON；同一服務支援頁面與版本化 API。資料目前於建置時載入，運行時無資料庫及持久磁碟需求。已完成品牌首頁、產品與專案列表及詳情、搜尋分類排序、技術標籤及相關項目、Labs 階段、開發公告及版本紀錄、狀態中心、KU AI 工作台、桌面與手機助理面板、雙主題及相容網址。

狀態服務採固定公開端點、不跟隨轉址、2.5 秒逾時、4 KiB 健康回應上限、30 秒快取及每項服務同時只送一個請求。探測失敗時呈現未知或已確認的異常。AI 邊界保留情境、能力、工作階段、權限、工具、任務和事件型別。工作台可檢視接入狀態，現階段沒有已授權對話、任務執行、記憶、模型路由或額度功能。DiscordAutoBot 舊專案 ID 與 KU AI 產品使用同一筆目錄資料。

## 協作與驗收

| 角色 | 交付 |
| --- | --- |
| PM、架構、整合 | 盤點、架構藍圖、環境、資料修訂、內頁、相容路由、Dockerfile、整合與瀏覽器驗收 |
| 前端、UI/UX | 首頁、共用導覽、主題 tokens、響應式工作台面板及舊首頁錨點 |
| 後端、安全 | Zod Repository、查詢服務、版本化 API、狀態與 liveness、資安審查 |
| AI 接入、DevOps 文件 | 上游契約研究、停用時的型別化介面、部署與回滾、資料及 API 文件 |
| QA | Vitest 目錄、API、健康探測、隔離與瀏覽器端到端驗收 |

| 驗收 | 結果 |
| --- | --- |
| Next.js 路由型別生成與 TypeScript strict | 通過 |
| ESLint | 通過 |
| Vitest 單元與整合 | 35 通過。含查詢輸入、非公開資料、XSS 文字轉義、探測目的地及轉址、快取、逾時、助理停用時不對外送出請求 |
| Production build | 通過 |
| Production standalone | 啟動、liveness、首頁、公開目錄、CSS、既有 favicon 通過 |
| Playwright / Edge | 8 通過。320/390/768/1024/1440 px 無橫向溢出與正常流程 Console Error。包含助理鍵盤操作、主題持久、篩選、舊網址 |
| V3 完整性 | 10 個舊 ID 保留。8 筆記錄相同，另外 2 筆只有經查證的正式版相關欄位更新。兩個舊 SVG 內容相符（已正規化換行） |
| Docker build、容器啟動及 healthcheck | 嘗試後受阻。Windows 找不到 Docker CLI/Engine，WSL 無可用發行版 |
| 已接入的 KU AI 真實離線 | 暫無已授權端點可測。驗收涵蓋未接入安全降級、站點可用、外部探測失敗 |
| Coolify、Cloudflare staging | 待在候選容器可運行的 staging 核查，未改動正式規則 |

資安審查涵蓋公開欄位、舊連結、HTML 轉義、SSRF 目的地與輸入驗證。完整與 production npm audit 當時均回報 0 項已知漏洞。實際 CDN 標頭、代理快取和 staging 可用性仍需驗證。

## 資源、啟動與回滾

本機 Windows standalone 單次觀測約 94 MiB working set、目錄 API 約 35 ms、程序啟動到第一次健康回應約 7.1 秒。數字為本機單次冒煙測試。未量測容器、正式 VPS、持續負載或並發容量。建置限制一個 Next.js worker。建議用 CI 或 staging 建置映像後再測量 VPS RAM 與冷啟動。

本機使用 `npm ci`、`npm run build`、`npm start`。Docker 使用 `docker build -t kuhub:v4.0.0-rc.1 .`，容器 HTTP 埠為 3000。Coolify 先以獨立 staging 資源驗收 Dockerfile、健康檢查與快取，再核准流量切換。回滾以原 V3 靜態資源重新接回正式入口，詳見 V4_DEPLOYMENT.md。開發分支 `codex/kuhub-v4.0` 在本機交付，正式分支及上游服務沒有接受 V4 變更。

V4.1 優先完成有權杖受眾及權限範圍的 KU AI 接入契約、staging 容器和代理驗收。待內容管理需求明確，再透過既有 Repository 介面評估 PostgreSQL 或 CMS。
