import { chmod, cp, rm } from "node:fs/promises";

// Vite hashes chunk names. Merging builds would ship obsolete assets in the CLI.
const web = new URL("./dist/web/", import.meta.url);
await rm(web, { recursive: true, force: true });
await cp(new URL("../web/dist/", import.meta.url), web, { recursive: true });
await chmod(new URL("./dist/index.js", import.meta.url), 0o755);
