export interface DeviceSigner {
  publicKey: string;
  sign(nonce: string): Promise<string>;
}
export interface SessionBroker {
  login(): Promise<string>;
  revoke(token: string): Promise<void>;
}
export interface KuFeature {
  key: string;
  name: string;
  allowed: boolean;
}
export class KuError extends Error {
  constructor(readonly status: number) {
    super("KU request failed (" + status + ")");
  }
}
export class KuClient {
  #token: string;
  #device?: { id: string; key: DeviceSigner };
  constructor(
    private base: string,
    private product: string,
    private version: string,
    token: string,
  ) {
    const u = new URL(base);
    if (
      u.origin !== base ||
      !(
        u.protocol === "https:" ||
        (u.protocol === "http:" &&
          ["127.0.0.1", "localhost"].includes(u.hostname))
      ) ||
      !/^[\w-]+$/.test(product)
    )
      throw Error("Invalid product origin");
    this.#token = token;
  }
  static async login(
    base: string,
    product: string,
    version: string,
    broker: SessionBroker,
  ) {
    return new KuClient(base, product, version, await broker.login());
  }
  async logout(broker: SessionBroker) {
    const previous = this.#token;
    this.#token = "";
    this.#device = undefined;
    if (previous) await broker.revoke(previous);
  }
  bind(id: string, key: DeviceSigner) {
    this.#device = { id, key };
  }
  async #call<T = unknown>(
    path: string,
    body?: object,
    proof = false,
    operation?: string,
  ): Promise<T> {
    if (!this.#token) throw new KuError(401);
    const headers: Record<string, string> = {
      authorization: "Bearer " + this.#token,
      "x-ku-version": this.version,
    };
    if (operation) headers["idempotency-key"] = operation;
    if (body) headers["content-type"] = "application/json";
    if (proof && this.#device) {
      const { id, key } = this.#device;
      const { nonce } = await this.challenge();
      Object.assign(headers, {
        "x-ku-device": id,
        "x-ku-nonce": nonce,
        "x-ku-signature": await key.sign(nonce),
      });
    }
    const response = await fetch(this.base + "/api/v1/" + path, {
      headers,
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
      method: body ? "POST" : "GET",
      body: body
        ? JSON.stringify({ ...body, product: this.product })
        : undefined,
    });
    if (response.status === 401) this.#token = "";
    if (!response.ok) throw new KuError(response.status);
    const result = await response.json();
    if (!result || !("data" in result) || result.error) throw new KuError(502);
    return result.data;
  }
  me() {
    return this.#call("me");
  }
  licenses() {
    return this.#call("me/licenses");
  }
  products() {
    return this.#call("me/products");
  }
  subscriptions() {
    return this.#call("me/subscriptions");
  }
  entitlements() {
    return this.#call("me/entitlements");
  }
  beta() {
    return this.#call("me/beta");
  }
  devices() {
    return this.#call("me/devices");
  }
  access() {
    return this.#call("products/" + this.product + "/access", undefined, true);
  }
  latest(
    params: { platform?: string; architecture?: string; channel?: string } = {},
  ) {
    return this.#call(
      "products/" + this.product + "/latest?" + new URLSearchParams(params),
      undefined,
      true,
    );
  }
  async features() {
    const items = await this.#call<KuFeature[]>(
      "products/" + this.product + "/features",
      undefined,
      true,
    );
    if (
      !Array.isArray(items) ||
      items.some(
        (f) =>
          typeof f.key !== "string" ||
          typeof f.name !== "string" ||
          typeof f.allowed !== "boolean",
      )
    )
      throw new KuError(502);
    return items;
  }
  execute(key: string, operation: string = crypto.randomUUID()) {
    return this.#call(
      "products/" + this.product + "/execute",
      { key },
      true,
      operation,
    );
  }
  redeem(code: string) {
    return this.#call("licenses/redeem", { code });
  }
  invite(code: string) {
    return this.#call("invitations/redeem", { code });
  }
  apply(program: string) {
    return this.#call("beta/apply", { program });
  }
  challenge() {
    return this.#call<{ nonce: string }>("devices/challenge", {});
  }
  async register(name: string, platform: string, key: DeviceSigner) {
    const { nonce } = await this.challenge();
    return this.#call("devices/register", {
      name,
      platform,
      version: this.version,
      publicKey: key.publicKey,
      signature: await key.sign(nonce),
      nonce,
    });
  }
  async revoke(id: string) {
    const result = await this.#call("devices/revoke", { id });
    if (this.#device?.id === id) this.#device = undefined;
    return result;
  }
}
