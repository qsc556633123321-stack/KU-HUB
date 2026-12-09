# KUHUB V4.0 部署與回滾

V4 使用 Node.js 24 Alpine 多階段容器、Next.js standalone 輸出及非 root 執行使用者。Dockerfile 複製 standalone 伺服器、`.next/static` 和 `public`，由 `node server.js` 啟動。V3 靜態站的部署資源與正式網域可在 staging 期間繼續承接正式流量。候選版不需要資料庫遷移或上游憑證。

```mermaid
flowchart LR
  Commit["V4 候選分支的固定 commit"] --> Build["Coolify Dockerfile 建置"]
  Build --> Probe["非 root 容器與 /api/health"]
  Probe --> Staging["獨立 staging 網域"]
  Staging --> Review["驗收與切換核准"]
  Review --> Edge["Cloudflare 正式網域"]
  Edge --> V4["已驗收 V4 容器"]
  Edge -. 回復原流量設定 .-> V3["保留中的 V3 靜態站"]
```

## 本機容器驗證

在有 Docker Engine 的環境執行，並以不同標籤識別候選映像：

```sh
docker build -t kuhub:v4-local .
docker run --rm --name kuhub-v4 -p 127.0.0.1:3000:3000 kuhub:v4-local
```

另開終端確認 `http://127.0.0.1:3000/api/health` 回傳 200 和健康狀態，再查看首頁與深層路由。容器預設使用 `PORT=3000`、`HOSTNAME=0.0.0.0`。容器健康檢查只驗證自身應用可接收請求，不以 EventFlow 或 KU AI 的狀態決定是否承接流量。

目前的 Windows 驗證環境沒有可用 Docker Engine 或已配置的 WSL Linux 發行版。映像建置、容器啟動、健康檢查與停止／回復演練需在具備 Docker 的 staging 執行。 [Next.js standalone 文件](https://nextjs.org/docs/app/api-reference/config/next-config-js/output)

## Staging 設定與核對

1. 待授權後，在 Coolify 建立獨立候選資源，指定 `codex/kuhub-v4.0` 的候選 commit，選用 Dockerfile 建置方式。Base Directory 為 `/`，Dockerfile 為儲存庫根目錄的 `Dockerfile`。容器服務埠為 `3000`，不需建立對外公開主機埠。 [Coolify Dockerfile 文件](https://coolify.io/docs/applications/builds/dockerfile)
2. 綁定核准的 staging 網域並檢查 HTTPS。驗證映像隨附的健康檢查，或在 Coolify 設為 HTTP `GET /api/health`、埠 `3000`。健康檢查必須先通過，再跑瀏覽器及 API 驗收。 [Coolify 健康檢查文件](https://coolify.io/docs/applications/configuration/health-checks)
3. 確認首頁、所有主要頁面、舊版詳情轉址、API 錯誤、Next 靜態資產及 EventFlow 正式入口。若公開探測無法連線，查核 HTTPS egress、Cloudflare 挑戰或逾時，並確認畫面能顯示「尚未確認」。
4. 記錄候選 commit、成功建置的映像標籤或 digest、健康檢查、部署紀錄及驗收結果。另行核准後才進行正式網域切換。保留 V3 資源、原網域指向及回復所需的版本資訊。

## Cloudflare 快取核對

只能在已核准的 KUHUB hostname 範圍檢查或調整規則。盤點是否存在會覆蓋 Origin Cache-Control 的 Cache Everything、Edge TTL 或 Cache Response Rule。對 `/api/*`、`/project.html` 及動態頁面使用 Bypass Cache 或維持不快取的預設行為，避免 API 結果、狀態內容與 Next 的不同回應格式彼此污染。讓 `/_next/static/*` 的帶內容雜湊資產遵循來源的長效快取標頭。未帶版本的 `/assets/*` 按來源快取策略處理。 [Cloudflare Cache Rules](https://developers.cloudflare.com/cache/how-to/cache-rules/settings/) · [動態內容快取排查](https://developers.cloudflare.com/cache/troubleshooting/dynamic-content-and-login-issues/)

重複請求 API 和頁面並比對 `Cache-Control`、`Vary`、`CF-Cache-Status`、轉址 `Location` 及靜態資產的 200 回應。依規則配置可能顯示 `DYNAMIC` 或 `BYPASS`。只在明確確認舊文件被快取並獲准時清除該 URL。目前未能查閱正式 Cloudflare 規則。

## 正式切換與回滾

1. 切換前備妥 V3 正式資源、原 hostname 設定、候選映像與最後一輪驗收結果。完整 V3 復原演練應在 staging 完成。
2. 正式驗收失敗時，依核准的變更紀錄移回 V3 靜態資源及原網域指向。若已完成遷移且只需回退至先前 V4 映像，確認 Coolify 仍保留該映像及適用的回滾選項。Coolify 回滾採用目前的執行設定，切換部署類型的首次遷移須獨立保留 V3 回復路徑。 [Coolify 回滾文件](https://coolify.io/docs/applications/deployments/rollbacks)
3. 回復後檢查 HTTPS、首頁版本、舊專案詳情連結及 CSS/JS。檢查 EventFlow 原入口可用並保存結果。
