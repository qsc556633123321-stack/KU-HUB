# KU HUB V4.0 與 Kuro AI

已查閱 DiscordAutoBot 的 `3b73691`。上游的 現況文件 `docs/CURRENT_STATE.md` 說明已實作少量 OpenAI 輔助的文案與整理功能，以及使用 Discord OAuth 與伺服器端權限檢查的 Dashboard。既有 Organizer 頻道規則屬於 Guild 範圍。上游的 API 契約 `docs/API_CONTRACT.md` 將通用助理、工具及串流列為後續工作。

## KU HUB 實作

`src/core/assistant.ts` 提供網站和 API 共用的公開狀態。狀態為 `not-configured`，對話、情境、帳號與工作階段、工具、權限、任務與事件均顯示為不可用。請求會收到固定的 `assistant-not-configured` 結果，且不建立 session、不傳送或儲存輸入，也沒有網路 transport。

此模組的型別是 KU HUB 的本地整合邊界。情境描述各請求的工作階段、範圍與關聯 ID。權限契約區分拒絕、需確認與允許，工具契約攜帶冪等鍵，任務和事件各自具有識別及時間資訊。這些型別描述必要資料，實際授權與驗證仍需在經驗證的伺服器端 transport 啟用時實作。通用助理端點、WebSocket、模型路由、個人記憶及治理操作目前都維持關閉。

## 接入條件

1. 確認 Kuro AI 提供已實作、版本化、可驗證的公開或內部 API 契約。使用專用的伺服器端 transport，依個別操作驗證回應格式。
2. 由上游驗證工作階段、使用者身分與資料範圍。Session ID 或 Guild ID 只識別資源，授權由伺服器決定。使用者輸入、外部文字和工具回應一律視為未受信任資料。
3. 讓確定性政策控制工具使用、確認、冪等與稽核。上線前補齊權限隔離、拒絕路徑、上游逾時與錯誤脫敏測試。供應商與上游憑證只留在伺服器端。
