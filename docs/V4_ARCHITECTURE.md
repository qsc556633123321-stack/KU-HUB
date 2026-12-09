# KUHUB V4 Architecture

V3 uses static HTML, client-side catalog fetching and one public JSON inventory. V4 moves catalog and integration boundaries into a server-rendered Next.js modular monolith. The JSON remains the migration source. A repository interface decouples validation and reads from eventual CMS or PostgreSQL storage.

```mermaid
flowchart LR
  Browser --> Next[Next.js pages and versioned API]
  Next --> Catalog[Catalog service]
  Catalog --> Repo[Catalog repository]
  Repo --> JSON[Public project JSON]
  Next --> Registry[Fixed status registry]
  Registry --> HTTPS[Approved public origins]
  Next --> Adapter[KU AI boundary]
```

Public pages and read-only APIs share allowed catalog fields. Product identity is derived from the same project records. Existing project query links redirect internally to the canonical detail page. KU AI uses the existing DiscordAutoBot identity. Provider credentials and writes stay outside the browser.
