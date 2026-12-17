# KU ID 本機驗收索引

[開發報告](../../V4.2_DEVELOPMENT_REPORT.md) · [功能矩陣](feature-matrix.md) · [API 摘要](api-summary.md) · [測試結果](../../V4.2_TEST_RESULTS.md) · [量測](engineering-metrics.json)

## 藍圖

[系統](architecture.svg) · [身分邊界](identity-architecture.svg) · [實體關聯](erd.svg) · [SSO](sso-sequence.svg) · [產品關聯](account-linking.svg) · [候選部署](deployment.svg)

## Edge 實際畫面

[登入](screenshots/login.png) · [註冊](screenshots/register.png) · [驗證](screenshots/verify.png) · [會員](screenshots/account.png) · [深色](screenshots/account-dark.png) · [手機](screenshots/account-mobile.png) · [安全](screenshots/security.png) · [MFA，已遮蔽 QR](screenshots/mfa.png)

[授權](screenshots/consent.png) · [綁定](screenshots/connections.png) · [產品 A](screenshots/product-a.png) · [產品 B](screenshots/product-b.png) · [會員後台](screenshots/admin-users.png) · [Client 後台](screenshots/admin-applications.png)

在隔離資料庫使用隨機測試信箱。圖中產品 A 與 B 僅為本機測試，不代表正式接入。執行 npm run test:local 會更新這些截圖，測試資料、時間與識別碼會變動。
