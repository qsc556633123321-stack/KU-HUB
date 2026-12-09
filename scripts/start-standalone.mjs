import { cp } from "node:fs/promises";

const build = new URL("../.next/", import.meta.url);
await Promise.all([
  cp(new URL("../public/", import.meta.url), new URL("standalone/public/", build), { recursive: true }),
  cp(new URL("static/", build), new URL("standalone/.next/static/", build), { recursive: true }),
]);
process.env.HOSTNAME = "127.0.0.1";
process.env.NODE_ENV = "production";
await import(new URL("standalone/server.js", build).href);
