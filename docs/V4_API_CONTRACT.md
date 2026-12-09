# KUHUB V4.0 公開 API

本版提供公開、唯讀的 HTTP GET 介面。健康端點為 `/api/health`，產品資料端點使用 `/api/v1`。成功回應為 `{"data": ...}`，應用程式錯誤回應為 `{"error":{"code":"…","message":"…"}}`。JSON API 告知快取層 `Cache-Control: no-store`。

```mermaid
sequenceDiagram
  participant Client as 公開客戶端
  participant API as KUHUB API
  participant Catalog as 目錄服務
  participant Status as 公開狀態服務
  participant AI as KU AI 整合邊界
  alt 查詢專案或產品
    Client->>API: GET /api/v1/projects
    API->>Catalog: 驗證並查詢公開目錄
    Catalog-->>API: 公開資料
  else 查詢服務狀態
    Client->>API: GET /api/v1/status
    API->>Status: 固定公開端點讀取
    Status-->>API: 簡化狀態
  else 查詢助理整合
    Client->>API: GET /api/v1/assistant/status
    API->>AI: 讀取整合設定
    AI-->>API: not-configured
  end
  API-->>Client: JSON
```

| GET 路徑 | 回應資料 |
| --- | --- |
| `/api/health` | liveness，`{"status":"ok"}`。 |
| `/api/v1/projects`、`/api/v1/projects/{id}` | 依篩選與排序的公開專案清單，或單一公開專案。 |
| `/api/v1/products`、`/api/v1/products/{id}` | 依篩選與排序的公開產品清單，或單一產品。產品可用對應 slug。 |
| `/api/v1/stats` | `projectCount`、`productCount`、`domainCount`、`featuredCount`、`liveCount`、`labCount`。 |
| `/api/v1/ecosystem` | 技術領域和所屬公開專案。 |
| `/api/v1/updates` | 日期由新至舊的公開更新。 |
| `/api/v1/status`、`/api/v1/status/{id}` | 服務狀態清單或指定服務的狀態。服務 ID 目前為 `kuhub`、`eventflow`、`ku-ai`。 |
| `/api/v1/assistant/status` | `status`、`mode` 及對外訊息。目前是 `not-configured` 與 `contract-only`。 |
| `/api/v1/assistant/capabilities` | 能力清單，每項包含 `id`、`label`、`status`。目前全部為 `unavailable`。 |

專案與產品清單支援 `q`（最長 160 字元）、`category`、`status`、`domain` 與 `sort`（`newest`、`oldest`、`name`）。預設依最近更新排序，沒有日期的項目排在有日期的項目後。搜尋支援多關鍵字及全形半形正規化。未知、重複或不合法的查詢欄位回傳 400 `invalid_query`。未知資源回傳 404 `not_found`，內部例外形成 500 `temporarily_unavailable`。

狀態服務只探測固定的 KUHUB 網站和 EventFlow 健康端點，回傳 `id`、`name`、`state`、`checkedAt`、`mode`。狀態含 `operational`、`degraded`、`unavailable`（探測回傳 HTTP 503）、`maintenance`（名冊明確配置）、`unknown`、`not-configured`。探測為有 2.5 秒逾時的單次觀察，程序內短暫共用同一結果（30 秒），沒有永久可用率紀錄。API 只提供簡化結果，正式站外部驗收仍需另外確認。對話、工作階段建立、寫入及任務執行沒有公開端點。
