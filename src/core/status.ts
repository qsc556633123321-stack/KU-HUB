type Service = Readonly<{ id: "kuhub" | "eventflow" | "ku-ai"; name: string }>;
type CheckConfiguration =
  | Readonly<{ kind: "probe"; url: string; method: "HEAD" | "GET" }>
  | Readonly<{ kind: "maintenance" }>
  | Readonly<{ kind: "unconfigured" }>;
type RegisteredService = Service & Readonly<{ check: CheckConfiguration }>;

const registry: readonly RegisteredService[] = [
  { id: "kuhub", name: "KUHUB", check: { kind: "probe", url: "https://kuhub.net/", method: "HEAD" } },
  { id: "eventflow", name: "EventFlow", check: { kind: "probe", url: "https://eventflow.kuhub.net/api/health", method: "GET" } },
  { id: "ku-ai", name: "KU AI", check: { kind: "unconfigured" } },
];

export const publicStatusRegistry: readonly Service[] = registry.map(({ id, name }) => ({ id, name }));

export type ServiceState = "operational" | "degraded" | "unavailable" | "maintenance" | "unknown" | "not-configured";
export type ServiceStatus = Service & {
  state: ServiceState;
  checkedAt: string | null;
  mode: "http" | "health" | "maintenance" | "unconfigured";
};

const timeoutMs = 2_500;
const cacheMs = 30_000;
const maxHealthBytes = 4_096;

type ProbeEndpoint = Extract<CheckConfiguration, { kind: "probe" }>;

async function healthState(response: Response): Promise<ServiceState> {
  const stream = response.body;
  if (!stream) return "unknown";
  const reader = stream.getReader();
  try {
    const decoder = new TextDecoder();
    let text = "";
    let bytes = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxHealthBytes) return "unknown";
      text += decoder.decode(value, { stream: true });
    }
    const payload: unknown = JSON.parse(text + decoder.decode());
    if (typeof payload !== "object" || payload === null || !("ok" in payload)) return "unknown";
    if (payload.ok === true) return "operational";
    return payload.ok === false ? "degraded" : "unknown";
  } finally {
    void reader.cancel().catch(() => undefined);
  }
}

export class StatusService {
  private readonly cache = new Map<Service["id"], { value: ServiceStatus; expiresAt: number }>();
  private readonly pending = new Map<Service["id"], Promise<ServiceStatus>>();

  constructor(
    private readonly request: typeof fetch = (...args) => fetch(...args),
    private readonly now: () => number = Date.now,
  ) {}

  private async probe(service: Service, endpoint: ProbeEndpoint): Promise<ServiceStatus> {
    let state: ServiceState = "unknown";
    try {
      const result = await this.request(endpoint.url, {
        method: endpoint.method,
        redirect: "manual",
        credentials: "omit",
        cache: "no-store",
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (result.ok) state = endpoint.method === "GET" ? await healthState(result) : "operational";
      else {
        void result.body?.cancel().catch(() => undefined);
        if (result.status === 503) state = "unavailable";
        else if (result.status >= 500 && result.status <= 599) state = "degraded";
      }
    } catch {
      // Network and timeout errors cannot establish an upstream outage.
    }
    return { ...service, state, checkedAt: new Date(this.now()).toISOString(), mode: endpoint.method === "GET" ? "health" : "http" };
  }

  private check({ check, ...service }: RegisteredService): Promise<ServiceStatus> {
    if (check.kind === "unconfigured") {
      return Promise.resolve({ ...service, state: "not-configured", checkedAt: null, mode: "unconfigured" });
    }
    if (check.kind === "maintenance") {
      return Promise.resolve({ ...service, state: "maintenance", checkedAt: null, mode: "maintenance" });
    }

    const cached = this.cache.get(service.id);
    if (cached && cached.expiresAt > this.now()) return Promise.resolve(cached.value);
    const pending = this.pending.get(service.id);
    if (pending) return pending;

    const task = this.probe(service, check)
      .then((value) => {
        this.cache.set(service.id, { value, expiresAt: this.now() + cacheMs });
        return value;
      })
      .finally(() => this.pending.delete(service.id));
    this.pending.set(service.id, task);
    return task;
  }

  getStatuses(): Promise<ServiceStatus[]> {
    return Promise.all(registry.map((service) => this.check(service)));
  }

  async getStatus(id: string): Promise<ServiceStatus | undefined> {
    const service = registry.find((candidate) => candidate.id === id);
    return service ? this.check(service) : undefined;
  }
}

const statusService = new StatusService();
export const getStatuses = () => statusService.getStatuses();
export const getStatus = (id: string) => statusService.getStatus(id);
