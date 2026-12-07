export interface Advisory {
  id: string;
  package: string;
  severity: string;
  title: string;
  url?: string;
  nodes: string[];
}
export interface AllowlistEntry {
  id: string;
  package: string;
  path: string;
  reason: string;
  review: string;
}
export interface AuditResult {
  blocking: Advisory[];
  allowed: Advisory[];
  expired: (Advisory & { review: string })[];
  unused: AllowlistEntry[];
}
export const ALLOWLIST: string;
export function blockingAdvisories(report: unknown): Advisory[];
export function validateAllowlist(allowlist: AllowlistEntry[]): void;
export function checkAudit(report: unknown, allowlist: AllowlistEntry[], today: string): AuditResult;
