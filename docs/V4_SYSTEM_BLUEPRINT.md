# System blueprint

1. Validate V3 inventory and the read-only upstream contracts. Preserve catalog IDs and existing project URLs.
2. Implement the repository and the shared public read service. Keep health probes isolated from catalog availability.
3. Build home, directories, detail, Labs, updates, status and assistant routes.
4. Validate type/lint/build, browser and API behavior. Package a single non-root standalone service.
5. Deliver the candidate on its development branch for staging approval.

Current scope includes public reads and a safe assistant connection boundary. Account linking, memory, model routing, usage budgets, AI task execution, persistent monitoring and CMS storage are deferred until their contracts and authorization exist.
