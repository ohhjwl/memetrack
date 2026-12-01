import { createServerFn } from "@tanstack/react-start";
import { getSql } from "@/lib/db";
import { authMiddleware } from "@/lib/auth/middleware";
import type { Contest } from "@/lib/contest-core";

export type { Contest, ContestRow, ContestWeek, ContestWinner, ContestMine } from "@/lib/contest-core";

/** This week's contest board, past winners, and the caller's own standing. Settles finished weeks first. */
export const getContest = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<Contest> => {
    const sql = await getSql();
    const { buildContest } = await import("@/lib/contest.server");
    return buildContest(sql, context.userId);
  });
