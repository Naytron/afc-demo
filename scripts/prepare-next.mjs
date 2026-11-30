import { cp } from "node:fs/promises";
import { resolve } from "node:path";

const web = resolve(import.meta.dirname, "../src/afc-web-next");
const standalone = `${web}/.next/standalone/src/afc-web-next`;
await cp(`${web}/public`, `${standalone}/public`, { recursive: true });
await cp(`${web}/.next/static`, `${standalone}/.next/static`, { recursive: true });
