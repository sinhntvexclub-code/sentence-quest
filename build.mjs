import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { execSync } from "node:child_process";
let b64 = "";
for (const p of ["part01.b64","part02.b64","part03.b64","part04.b64","part05.b64"]) {
  b64 += readFileSync("thu-vien-sach-ai-pkg/" + p, "utf8").trim();
}
writeFileSync("dist.tar.gz", Buffer.from(b64, "base64"));
mkdirSync("dist", { recursive: true });
execSync("tar -xzf dist.tar.gz -C dist", { stdio: "inherit" });
console.log("built dist from package");
