import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build as esbuild } from "esbuild";
import esbuildPluginPino from "esbuild-plugin-pino";
import { readFile, rm, writeFile } from "node:fs/promises";

// Plugins (e.g. 'esbuild-plugin-pino') may use `require` to resolve dependencies
globalThis.require = createRequire(import.meta.url);

const artifactDir = path.dirname(fileURLToPath(import.meta.url));

async function buildAll() {
  const planOnly = process.argv[2] === "--recovery-plan";
  const distDir = path.resolve(artifactDir, planOnly ? "dist-plan" : "dist");
  await rm(distDir, { recursive: true, force: true });

  await esbuild({
    entryPoints: planOnly
      ? { index: path.resolve(artifactDir, "src/recovery-plan-service.ts") }
      : [path.resolve(artifactDir, "src/index.ts")],
    platform: "node",
    bundle: true,
    format: "esm",
    outdir: distDir,
    outExtension: { ".js": ".mjs" },
    logLevel: "info",
    // Some packages may not be bundleable, so we externalize them, we can add more here as needed.
    // Some of the packages below may not be imported or installed, but we're adding them in case they are in the future.
    // Examples of unbundleable packages:
    // - uses native modules and loads them dynamically (e.g. sharp)
    // - use path traversal to read files (e.g. @google-cloud/secret-manager loads sibling .proto files)
    external: [
      "*.node",
      "pg",
      "pg-native",
      "pdf-parse",
      "pdf-parse/lib/pdf-parse",
      "xlsx",
      "mammoth",
      "sharp",
      "better-sqlite3",
      "sqlite3",
      "canvas",
      "bcrypt",
      "argon2",
      "fsevents",
      "re2",
      "farmhash",
      "xxhash-addon",
      "bufferutil",
      "utf-8-validate",
      "ssh2",
      "cpu-features",
      "dtrace-provider",
      "isolated-vm",
      "lightningcss",
      "pg-native",
      "oracledb",
      "mongodb-client-encryption",
      "nodemailer",
      "handlebars",
      "knex",
      "typeorm",
      "protobufjs",
      "onnxruntime-node",
      "@tensorflow/*",
      "@prisma/client",
      "@mikro-orm/*",
      "@grpc/*",
      "@swc/*",
      "@aws-sdk/*",
      "@azure/*",
      "@opentelemetry/*",
      "@google-cloud/*",
      "@google/*",
      "googleapis",
      "firebase-admin",
      "@parcel/watcher",
      "@sentry/profiling-node",
      "@tree-sitter/*",
      "aws-sdk",
      "classic-level",
      "dd-trace",
      "ffi-napi",
      "grpc",
      "hiredis",
      "kerberos",
      "leveldown",
      "miniflare",
      "mysql2",
      "newrelic",
      "odbc",
      "piscina",
      "realm",
      "ref-napi",
      "rocksdb",
      "sass-embedded",
      "sequelize",
      "serialport",
      "snappy",
      "tinypool",
      "usb",
      "workerd",
      "wrangler",
      "zeromq",
      "zeromq-prebuilt",
      "playwright",
      "puppeteer",
      "puppeteer-core",
      "electron",
    ],
    sourcemap: "linked",
    plugins: [
      // pino relies on workers to handle logging, instead of externalizing it we use a plugin to handle it
      esbuildPluginPino({ transports: ["pino-pretty"] })
    ],
    // Make sure packages that are cjs only (e.g. express) but are bundled continue to work in our esm output file
    banner: {
      js: `import { createRequire as __bannerCrReq } from 'node:module';
import __bannerPath from 'node:path';
import __bannerUrl from 'node:url';

globalThis.require = __bannerCrReq(import.meta.url);
globalThis.__filename = __bannerUrl.fileURLToPath(import.meta.url);
globalThis.__dirname = __bannerPath.dirname(globalThis.__filename);
    `,
    },
  });

  // esbuild-plugin-pino embeds the absolute build host outdir inside index.mjs.
  // A relocated Docker image would try to load worker threads from /tmp.
  // The bundle banner already sets globalThis.__dirname at runtime.
  const buildTimeResolver = "const outputDir = " + JSON.stringify(distDir) + ";";
  const runtimeResolver = "const outputDir = globalThis.__dirname;";
  const bundlePath = path.join(distDir, "index.mjs");
  const bundle = await readFile(bundlePath, "utf8");
  const occurrences = bundle.split(buildTimeResolver).length - 1;
  if (occurrences !== 1) {
    throw new Error("PINO_RELOCATABLE_WORKER_RESOLVER_UNVERIFIED:" + occurrences);
  }
  await writeFile(bundlePath, bundle.replace(buildTimeResolver, runtimeResolver));
  // Reuse the reviewed #450 page outside the public frontend directory.
  const holdPage = path.resolve(artifactDir, "../../scripts/dev/issue1968-panel-hold/index.html");
  await writeFile(path.join(distDir, "issue1968-hold.html"), await readFile(holdPage));
  // Update sourcesContent too, so source maps do not retain build-host paths.
  const mapPath = path.join(distDir, "index.mjs.map");
  const map = await readFile(mapPath, "utf8");
  const escapedBuildResolver = JSON.stringify(buildTimeResolver).slice(1, -1);
  const escapedRuntimeResolver = JSON.stringify(runtimeResolver).slice(1, -1);
  if (map.split(escapedBuildResolver).length - 1 !== 1) {
    throw new Error("PINO_RELOCATABLE_WORKER_SOURCEMAP_UNVERIFIED");
  }
  await writeFile(mapPath, map.replace(escapedBuildResolver, escapedRuntimeResolver));

}

buildAll().catch((err) => {
  console.error(err);
  process.exit(1);
});
