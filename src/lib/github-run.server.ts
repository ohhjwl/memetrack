import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { GITHUB_AUDIENCE, GITHUB_ISSUER, isAlertsWorkflow } from "./github-run-core.ts";

/** GitHub's public signing keys. jose caches them and limits how often it asks again. */
const githubKeys = createRemoteJWKSet(new URL(`${GITHUB_ISSUER}/.well-known/jwks`));

/** True only for a token GitHub signed for this repository's Alerts workflow on main. */
export async function verifyGithubRun(token: string, keys: JWTVerifyGetKey = githubKeys): Promise<boolean> {
  if (token.split(".").length !== 3) return false;
  try {
    const { payload } = await jwtVerify(token, keys, {
      issuer: GITHUB_ISSUER,
      audience: GITHUB_AUDIENCE,
      algorithms: ["RS256"],
      requiredClaims: ["exp"],
    });
    return isAlertsWorkflow(payload);
  } catch {
    return false;
  }
}
