/**
 * Who may start the scheduled jobs from GitHub Actions. The "Alerts" workflow
 * (`.github/workflows/alerts.yml`) sends the short-lived identity token GitHub signs for
 * each run, so there is no shared key to store. Signature, issuer, audience and expiry are
 * checked in github-run.server.ts; these rules pin the token to that one workflow on `main`
 * of this one repository. Ids, not names: a fork has its own id. Pure rules + tests.
 */

export const GITHUB_ISSUER = "https://token.actions.githubusercontent.com";
export const GITHUB_AUDIENCE = "memetrack-alerts-run";
/** ohhjwl/memetrack */
export const GITHUB_REPOSITORY_ID = "1455635544";

const WORKFLOW_SUFFIX = "/.github/workflows/alerts.yml@refs/heads/main";
const EVENTS = new Set(["schedule", "workflow_dispatch"]);

export function isAlertsWorkflow(claims: Record<string, unknown>): boolean {
  return (
    claims.repository_id === GITHUB_REPOSITORY_ID &&
    claims.ref === "refs/heads/main" &&
    typeof claims.workflow_ref === "string" &&
    claims.workflow_ref.endsWith(WORKFLOW_SUFFIX) &&
    typeof claims.event_name === "string" &&
    EVENTS.has(claims.event_name)
  );
}
