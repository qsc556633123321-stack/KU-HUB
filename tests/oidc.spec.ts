import { expect, test } from "@playwright/test";
import { randomBytes } from "node:crypto";
import { Client } from "pg";
import * as oidc from "openid-client";
import { digest, seal } from "../src/identity/grants";

test("Authorization code binds state, nonce and PKCE, expires and cannot be replayed", async ({
  request,
  baseURL,
}) => {
  const {
    QUALITY_DATABASE_URL: connectionString,
    KU_MAILBOX: mail,
    KU_ISSUER: issuer,
  } = process.env;
  if (!connectionString || !mail || !issuer || !baseURL) {
    test.skip();
    return;
  }
  test.setTimeout(60000);
  const source = new URL(connectionString);
  expect(
    source.hostname === "127.0.0.1" &&
      /^\/kuhub_qa_[a-f0-9]+$/.test(source.pathname),
  ).toBeTruthy();
  expect(
    [issuer, mail, baseURL].every((o) => new URL(o).hostname === "127.0.0.1"),
  ).toBeTruthy();
  const db = new Client({ connectionString });
  await db.connect();
  try {
    const id = "protocol-" + randomBytes(6).toString("hex"),
      secret = randomBytes(32).toString("base64url");
    const callback = "https://client.invalid/return";
    await db.query(
      "insert into ku_clients(id,name,product,kind,secret,redirects,logouts,scopes) values($1,'Protocol QA',$1,'web',$2,$3,'{}','{openid}')",
      [id, seal(secret), [callback]],
    );
    const origin = new URL(baseURL).origin;
    const post = async (action: string, data: object) => {
      const result = await request.post("/api/member?action=" + action, {
        headers: { origin },
        data,
      });
      expect(result.status()).toBe(200);
    };
    const password = randomBytes(22).toString("hex"),
      email = id + "@example.test";
    await post("register", {
      username: id,
      displayName: "Protocol QA",
      email,
      password,
      confirm: password,
      terms: true,
      privacy: true,
    });
    const messages = await (await fetch(mail + "/messages")).json();
    await post("verify", {
      token: messages
        .find((m: { email: string }) => m.email === email)
        .url.split("#token=")[1],
    });
    await post("login", { identifier: id, password });
    const config = await oidc.discovery(
      new URL(issuer),
      id,
      secret,
      oidc.ClientSecretBasic(secret),
      { execute: [oidc.allowInsecureRequests] },
    );
    async function authorize() {
      const expectedNonce = oidc.randomNonce(),
        expectedState = oidc.randomState(),
        pkceCodeVerifier = oidc.randomPKCECodeVerifier();
      const checks = {
        expectedNonce,
        expectedState,
        pkceCodeVerifier,
        idTokenExpected: true,
      };
      let next = oidc.buildAuthorizationUrl(config, {
        redirect_uri: callback,
        response_type: "code",
        scope: "openid",
        nonce: expectedNonce,
        state: expectedState,
        code_challenge_method: "S256",
        code_challenge: await oidc.calculatePKCECodeChallenge(pkceCodeVerifier),
      });
      for (let i = 0; i < 12; i++) {
        if (next.origin + next.pathname === callback) {
          const value = next.searchParams.get("code");
          if (!value) throw Error("Missing authorization code");
          return { checks, callbackUrl: next, key: digest(value) };
        }
        if (next.origin !== issuer) throw Error("Unexpected redirect target");
        let result = await request.get(next.href, { maxRedirects: 0 });
        if (
          result.status() === 200 &&
          next.pathname.startsWith("/interaction/")
        ) {
          result = await request.post(next.href, {
            maxRedirects: 0,
            headers: { origin: issuer },
            form: { answer: "yes" },
          });
        }
        expect([302, 303]).toContain(result.status());
        next = new URL(result.headers()["location"], next);
      }
      throw Error("Too many protocol transitions");
    }
    async function grant(
      flow: Awaited<ReturnType<typeof authorize>>,
      override: Partial<typeof flow.checks> = {},
    ) {
      try {
        const tokens = await oidc.authorizationCodeGrant(
          config,
          new URL(flow.callbackUrl),
          { ...flow.checks, ...override },
        );
        return tokens.id_token && tokens.access_token ? "issued" : "incomplete";
      } catch (e) {
        if (e instanceof oidc.ResponseBodyError) return e.error;
        if (e instanceof oidc.ClientError && e.cause instanceof Error) {
          if (e.cause.message.includes('"state"')) return "state";
          if (e.cause.message.includes('"nonce"')) return "nonce";
        }
        return "other";
      }
    }
    const first = await authorize();
    expect(await grant(first, { expectedState: oidc.randomState() })).toBe(
      "state",
    );
    expect(await grant(first)).toBe("issued");
    expect(await grant(first)).toBe("invalid_grant");
    expect(
      await grant(await authorize(), { expectedNonce: oidc.randomNonce() }),
    ).toBe("nonce");
    expect(
      await grant(await authorize(), {
        pkceCodeVerifier: oidc.randomPKCECodeVerifier(),
      }),
    ).toBe("invalid_grant");
    const expired = await authorize();
    expect(
      (
        await db.query(
          "update ku_objects set expires_at=now()-interval '1 minute' where model='AuthorizationCode' and key=$1 and client_id=$2",
          [expired.key, id],
        )
      ).rowCount,
    ).toBe(1);
    expect(await grant(expired)).toBe("invalid_grant");
  } finally {
    await db.end();
  }
});
