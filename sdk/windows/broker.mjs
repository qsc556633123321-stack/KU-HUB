import * as oidc from "openid-client";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { jwtVerify, createRemoteJWKSet } from "jose";
const issuer = new URL(process.env.KU_ISSUER);
const id = process.env.KU_CLIENT_ID;
const callback = "http://127.0.0.1:43911/callback";
async function main() {
  if (
    !process.stdout.isTTY &&
    process.platform === "win32" &&
    issuer.protocol === "https:"
  ) {
    const config = await oidc.discovery(
      issuer,
      id,
      { token_endpoint_auth_method: "none" },
      oidc.None(),
    );
    let previous = "";
    for await (const chunk of process.stdin) previous += chunk;
    if (previous.trim()) {
      await oidc.tokenRevocation(config, previous.trim());
      process.stdout.write("ok");
      return;
    }
    const nonce = oidc.randomNonce(),
      state = oidc.randomState(),
      verifier = oidc.randomPKCECodeVerifier();
    const auth = oidc.buildAuthorizationUrl(config, {
      response_type: "code",
      scope: "openid ku_access",
      redirect_uri: callback,
      state,
      nonce,
      code_challenge_method: "S256",
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
    });
    if (auth.protocol !== "https:") throw Error();
    const server = createServer(async (req, res) => {
      const current = new URL(req.url, callback);
      if (
        req.headers.host !== new URL(callback).host ||
        current.origin + current.pathname !== callback ||
        current.searchParams.get("state") !== state
      ) {
        res.writeHead(400).end();
        return;
      }
      server.close();
      try {
        const tokens = await oidc.authorizationCodeGrant(config, current, {
          pkceCodeVerifier: verifier,
          expectedState: state,
          expectedNonce: nonce,
          idTokenExpected: true,
        });
        await jwtVerify(
          tokens.id_token,
          createRemoteJWKSet(new URL(config.serverMetadata().jwks_uri)),
          { issuer: issuer.origin, audience: id, algorithms: ["RS256"] },
        );
        res
          .writeHead(200, {
            "Referrer-Policy": "no-referrer",
            "Cache-Control": "no-store",
          })
          .end("Signed in. Return to KU.");
        process.stdout.write(tokens.access_token);
      } catch {
        res.writeHead(403).end();
        process.exitCode = 1;
      }
    });
    server.on("error", () => {
      process.exitCode = 1;
    });
    server.listen(43911, "127.0.0.1", () =>
      spawn("rundll32.exe", ["url.dll,FileProtocolHandler", auth.href], {
        windowsHide: true,
        stdio: "ignore",
      }),
    );
    setTimeout(() => server.close(), 180000).unref();
  } else throw Error();
}
main().catch(() => {
  process.exitCode = 1;
});
