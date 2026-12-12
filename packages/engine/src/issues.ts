/** A problem found while checking a character or ability. Errors block approval; warnings inform. */
export interface Issue {
  severity: "error" | "warning";
  /** Stable machine-readable code, e.g. "skills.count". */
  code: string;
  /** Where the problem is, e.g. "levelFeats[0].abilityIncreases". */
  path: string;
  message: string;
}

export class IssueList {
  readonly items: Issue[] = [];
  error(code: string, path: string, message: string): void {
    this.items.push({ severity: "error", code, path, message });
  }
  warn(code: string, path: string, message: string): void {
    this.items.push({ severity: "warning", code, path, message });
  }
}

export const hasErrors = (issues: readonly Issue[]): boolean => issues.some((i) => i.severity === "error");
