import { copyFileSync, cpSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "node_modules", "monaco-editor");
const read = path => JSON.parse(readFileSync(path, "utf8"));
const version = read(join(source, "package.json")).version;
const pinned = read(join(root, "package-lock.json")).packages["node_modules/monaco-editor"].version;
if (version !== pinned) throw new Error("Monaco 与 lockfile 版本不一致，请先安装锁定依赖。");
const target = join(root, "public", "vendor", "monaco", version);
mkdirSync(target, { recursive: true });
cpSync(join(source, "min", "vs"), join(target, "vs"), { recursive: true });
for (const file of ["LICENSE", "ThirdPartyNotices.txt"]) {
  copyFileSync(join(source, file), join(target, file));
}
