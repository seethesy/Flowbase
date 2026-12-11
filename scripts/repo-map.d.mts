// Types for the repository index generator (REPO_MAP.md), so tests can import it.
export const INDEX_PATH: string;
export const MAP_PATH: string;
export function resolveImport(fromFile: string, specifier: string, exists: (path: string) => boolean): string | null;
export function namedImports(source: string): Map<string, string>;
export function apiMounts(source: string): { path: string; factory: string }[];
export function pageRoutes(source: string): ({ path: string; redirect: string } | { path: string; screen: string | null; redirect?: undefined })[];
export function lazyImports(source: string): Map<string, string>;
export function buildIndex(root?: string): { text: string; problems: string[] };
export function mapProblems(mapText: string, areaNames: string[], docs: string[]): string[];
export function listDocs(root?: string): string[];
