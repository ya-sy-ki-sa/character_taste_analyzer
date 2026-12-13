import { existsSync } from "node:fs";

// npm scripts prepend project-local binaries to PATH. Only use system Git.
const locations =
  process.platform === "win32"
    ? ["C:/Program Files/Git/cmd/git.exe"]
    : ["/usr/bin/git", "/usr/local/bin/git", "/opt/homebrew/bin/git", "/opt/local/bin/git"];
export const gitPath = locations.find((path) => existsSync(path));
if (!gitPath) throw new Error(`Git executable not found in: ${locations.join(", ")}`);
