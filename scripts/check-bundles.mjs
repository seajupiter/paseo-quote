import { build } from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const CLIENT_EXTERNALS = [
  "@getpaseo/plugin",
  "@getpaseo/plugin/client",
  "@getpaseo/plugin/client/ui",
  "@tanstack/react-query",
  "react",
  "react/jsx-runtime",
  "react-native",
  "zod",
];

const SERVER_EXTERNALS = [
  "@getpaseo/plugin",
  "@getpaseo/plugin/server",
  "@getpaseo/plugin/server/provider",
  "@getpaseo/plugin/server/acp",
  "@getpaseo/plugin/server/usage",
  "zod",
];

function createBoundaryGuard(forbiddenPrefixes) {
  return {
    name: "paseo-boundary-guard",
    setup(pluginBuild) {
      pluginBuild.onResolve({ filter: /.*/ }, (args) => {
        if (forbiddenPrefixes.some((prefix) => args.path.startsWith(prefix))) {
          return {
            errors: [
              { text: `Forbidden cross-runtime import: ${args.path} from ${args.importer}` },
            ],
          };
        }
        return null;
      });
    },
  };
}

const clientResult = await build({
  entryPoints: [path.join(root, "index.client.tsx")],
  bundle: true,
  write: false,
  minify: true,
  format: "cjs",
  platform: "neutral",
  mainFields: ["react-native", "browser", "module", "main"],
  external: CLIENT_EXTERNALS,
  plugins: [
    createBoundaryGuard([
      "node:",
      "./server",
      "../server",
      "@getpaseo/plugin/server",
      "@getpaseo/plugin/client/host",
    ]),
  ],
});

const serverResult = await build({
  entryPoints: [path.join(root, "index.server.ts")],
  bundle: true,
  write: false,
  minify: true,
  format: "esm",
  platform: "node",
  target: "node22",
  external: SERVER_EXTERNALS,
  plugins: [
    createBoundaryGuard([
      "./client",
      "../client",
      "react",
      "react-native",
      "@getpaseo/plugin/client",
    ]),
  ],
});

const clientBytes = clientResult.outputFiles[0].contents.byteLength;
const serverBytes = serverResult.outputFiles[0].contents.byteLength;

console.log(`Client bundle (minified): ${(clientBytes / 1024).toFixed(2)} KB (${clientBytes} bytes)`);
console.log(`Server bundle (minified): ${(serverBytes / 1024).toFixed(2)} KB (${serverBytes} bytes)`);

if (clientBytes > 100 * 1024) {
  console.error(`FAIL: Client bundle exceeded 100 KB target (${clientBytes} bytes)`);
  process.exit(1);
}
console.log("PASS: Both bundles built cleanly within Paseo runtime boundaries.");
