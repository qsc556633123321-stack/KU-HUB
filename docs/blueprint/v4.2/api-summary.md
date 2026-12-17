# KUHUB HTTP API

共 52 個 HTTP 方法與路徑組合。詳見 [OpenAPI](../../openapi.json) 與 [介面規則](../../V4.2_API_CONTRACT.md)。標準 OIDC、HTML、測試產品及本機信箱另計。

|方法|路徑|用途|
|---|---|---|
| GET | `/api/health` | 服務存活 |
| GET | `/api/ready` | 資料庫就緒 |
| GET | `/api/files/{id}` | 媒體串流，preview=1 需管理權限 |
| GET | `/api/v1/projects` | projects 公開清單 |
| GET | `/api/v1/projects/{id}` | projects 公開詳情 |
| GET | `/api/v1/products` | products 公開清單 |
| GET | `/api/v1/products/{id}` | products 公開詳情 |
| GET | `/api/v1/stats` | stats 公開查詢 |
| GET | `/api/v1/ecosystem` | ecosystem 公開查詢 |
| GET | `/api/v1/updates` | updates 公開查詢 |
| GET | `/api/v1/status` | status 公開查詢 |
| GET | `/api/v1/status/{id}` | status/{id} 公開查詢 |
| GET | `/api/v1/assistant/status` | assistant/status 公開查詢 |
| GET | `/api/v1/assistant/capabilities` | assistant/capabilities 公開查詢 |
| GET | `/api/v1/products/{id}/releases` | releases 版本查詢 |
| GET | `/api/v1/products/{id}/latest` | latest 版本查詢 |
| GET | `/api/v1/downloads/{id}` | 安裝檔下載 |
| GET | `/api/member` | 會員、安全事件及有效工作階段 |
| POST | `/api/member` | 依 action 執行會員操作。註冊、登入與復原無需 Cookie，其他操作須會員登入。 |
| GET | `/api/connections` | 綁定、授權與待確認清單 |
| POST | `/api/connections` | 產品以 Bearer 發起挑戰，會員以同源 Cookie 確認、取消、解綁或撤銷 |
| POST | `/api/admin/login` | 管理登入 |
| POST | `/api/admin/logout` | 管理登出 |
| GET | `/api/admin/products` | 管理查詢 products |
| POST | `/api/admin/products` | 管理寫入 products |
| GET | `/api/admin/products/{id}` | 管理查詢 products/{id} |
| POST | `/api/admin/products/{id}` | 管理寫入 products/{id} |
| GET | `/api/admin/homepage` | 管理查詢 homepage |
| POST | `/api/admin/homepage` | 管理寫入 homepage |
| GET | `/api/admin/homepage/{id}` | 管理查詢 homepage/{id} |
| POST | `/api/admin/homepage/{id}` | 管理寫入 homepage/{id} |
| GET | `/api/admin/announcements` | 管理查詢 announcements |
| POST | `/api/admin/announcements` | 管理寫入 announcements |
| GET | `/api/admin/announcements/{id}` | 管理查詢 announcements/{id} |
| POST | `/api/admin/announcements/{id}` | 管理寫入 announcements/{id} |
| GET | `/api/admin/settings` | 管理查詢 settings |
| POST | `/api/admin/settings` | 管理寫入 settings |
| GET | `/api/admin/settings/{id}` | 管理查詢 settings/{id} |
| POST | `/api/admin/settings/{id}` | 管理寫入 settings/{id} |
| GET | `/api/admin/admins` | 管理清單 admins |
| POST | `/api/admin/admins` | 管理員帳號維護 |
| GET | `/api/admin/audit` | 管理清單 audit |
| GET | `/api/admin/releases` | 管理清單 releases |
| POST | `/api/admin/releases` | 發布版本維護 |
| GET | `/api/admin/media` | 管理清單 media |
| POST | `/api/admin/media` | 上傳圖片 |
| POST | `/api/admin/admins/{id}` | 管理員帳號維護 |
| POST | `/api/admin/releases/{id}` | 發布版本維護 |
| POST | `/api/admin/media/{id}` | 更新媒體 |
| POST | `/api/admin/artifacts` | 上傳安裝檔 |
| POST | `/api/admin/artifacts/external` | 新增外部下載 |
| POST | `/api/admin/identity` | 管理會員或應用，建立或輪替 Web Client 的 data.secret 僅回傳一次 |
