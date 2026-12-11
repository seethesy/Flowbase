// `npm run docs:check-links` (CI `static`, `npm run verify`): the docs that
// map the repository must not point at things that are gone.
// - Relative Markdown links resolve to a file (or a folder), and a `#anchor` to
//   a heading of the linked Markdown file.
// - Repository paths written as code (`worker/routes/leads/leads.ts`,
//   `src/features/home/`) exist. A migration may be named by its number alone
//   (`drizzle/0142`), and a README may name paths inside its own folder
//   (`collector/README.md`: `src/run.ts`). Paths with a placeholder (`<area>`,
//   `*`, `{…}`) are skipped, and so are `.github/` and `.claude/`, which the docs
//   also use for the ops repo's workflows and for files kept only on one machine.
import { existsSync } from "node:fs";
import { readFile, readdir, stat } from "node:fs/promises";
import { resolve, dirname, extname } from "node:path";

const markdownIn = async (folder) =>
  (await readdir(folder)).filter((name) => name.endsWith(".md")).sort().map((name) => `${folder}/${name}`);
const files = ["README.md", "REPO_MAP.md", "AGENTS.md", "CLAUDE.md", "changelog/README.md", "collector/README.md",
  ...(await markdownIn("docs")), ...(await markdownIn("docs/features"))];
const errors = [];
const slug = (heading) => heading.toLowerCase().replace(/[^\w -]/g, "").replace(/ /g, "-");

const CODE_ROOTS = ["src", "worker", "shared", "tests", "scripts", "collector", "drizzle", "ops-templates", "changelog", "docs", "public"];
const CODE_PATH = new RegExp(`\`((?:${CODE_ROOTS.join("|")})/[^\`\\s]*)\``, "g");
const migrations = existsSync("drizzle") ? await readdir("drizzle") : [];

// The repository path a code span names, or null when it is not one to check.
function codePath(span) {
  if (/[<>*{}|…]|\.\.\./.test(span)) return null;
  // `file.ts:12`, `file.ts:12-30` and trailing punctuation name the same file.
  return span.replace(/:\d+(?:-\d+)?$/, "").replace(/[),.;:]+$/, "");
}
const pathExists = (path, file) =>
  existsSync(path) || (file.endsWith("README.md") && existsSync(`${dirname(file)}/${path}`)) || (/^drizzle\/\d{4}$/.test(path) && migrations.some((name) => name.startsWith(`${path.slice(8)}_`)));

for (const file of files) {
  const body = await readFile(file, "utf8");
  for (const [, target] of body.matchAll(/\]\(([^)]+)\)/g)) {
    if (/^(?:https?:|mailto:|\/)/.test(target)) continue;
    const [path, anchor] = target.split("#", 2);
    const destination = path ? resolve(dirname(file), decodeURI(path)) : resolve(file);
    try {
      const found = await stat(destination);
      if (!found.isFile() && !found.isDirectory()) throw new Error("not a file");
      if (anchor && extname(destination) === ".md") {
        const text = await readFile(destination, "utf8");
        const headings = [...text.matchAll(/^#{1,6} (.+)$/gm)].map((match) => slug(match[1]));
        if (!headings.includes(anchor)) throw new Error(`missing #${anchor}`);
      }
    } catch (error) {
      errors.push(`${file}: ${target} (${error.code === "ENOENT" ? "not found" : error.message})`);
    }
  }
  for (const [, span] of body.matchAll(CODE_PATH)) {
    const path = codePath(span);
    if (path && !pathExists(path, file)) errors.push(`${file}: \`${span}\` (no such path)`);
  }
}
if (errors.length) {
  console.error(errors.join("\n"));
  console.error("Fix the link or path, or rewrite the sentence if the file moved or was removed.");
  process.exitCode = 1;
} else console.log(`Checked relative links and code paths in ${files.length} documentation files`);
