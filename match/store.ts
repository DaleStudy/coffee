import { asc, eq } from "drizzle-orm";
import type { Database } from "../src/db/index.ts";
import { groupMembers, groups, rounds } from "../src/db/schema.ts";
import type { MatchHistory, Participant } from "./types.ts";

// D1은 한 문장에 바인딩 값을 100개까지 받는다. 조와 조원 모두 한 행이 값 3개다
const ROWS_PER_INSERT = 30;

function chunk<T>(rows: T[]): T[][] {
	const chunks: T[][] = [];
	for (let i = 0; i < rows.length; i += ROWS_PER_INSERT) {
		chunks.push(rows.slice(i, i + ROWS_PER_INSERT));
	}
	return chunks;
}

/**
 * 역할의 모든 회차를 오래된 것부터 돌려준다
 */
export async function loadHistory(
	db: Database,
	roleName: string,
): Promise<MatchHistory> {
	const [roundRows, groupRows, memberRows] = await db.batch([
		db
			.select({ id: rounds.id, matchedAt: rounds.matchedAt })
			.from(rounds)
			.where(eq(rounds.role, roleName))
			.orderBy(asc(rounds.matchedAt)),
		db
			.select({
				roundId: groups.roundId,
				position: groups.position,
				threadId: groups.threadId,
			})
			.from(groups)
			.innerJoin(rounds, eq(groups.roundId, rounds.id))
			.where(eq(rounds.role, roleName))
			.orderBy(asc(groups.position)),
		db
			.select({
				roundId: groupMembers.roundId,
				groupPosition: groupMembers.groupPosition,
				userId: groupMembers.userId,
			})
			.from(groupMembers)
			.innerJoin(rounds, eq(groupMembers.roundId, rounds.id))
			.where(eq(rounds.role, roleName))
			.orderBy(asc(groupMembers.userId)),
	]);

	const matches = roundRows.map((round) => {
		const roundGroups = groupRows.filter((g) => g.roundId === round.id);
		return {
			date: round.matchedAt.slice(0, 10),
			pairs: roundGroups.map((group) =>
				memberRows
					.filter(
						(m) => m.roundId === round.id && m.groupPosition === group.position,
					)
					.map((m) => m.userId),
			),
			threads: roundGroups.map((group) => group.threadId),
		};
	});

	return { matches };
}

/**
 * 새 회차를 조 구성, 조별 쓰레드 ID와 함께 한 번에 저장한다
 */
export async function saveRound(
	db: Database,
	roleName: string,
	matchedGroups: Participant[][],
	threads: (string | null)[],
	matchedAt: Date = new Date(),
): Promise<void> {
	const roundId = `${roleName}:${matchedAt.toISOString()}`;
	const groupRows = matchedGroups.map((_, position) => ({
		roundId,
		position,
		threadId: threads[position],
	}));
	const memberRows = matchedGroups.flatMap((group, position) =>
		group.map((p) => ({ roundId, groupPosition: position, userId: p.id })),
	);

	await db.batch([
		db.insert(rounds).values({
			id: roundId,
			role: roleName,
			matchedAt: matchedAt.toISOString(),
		}),
		...chunk(groupRows).map((rows) => db.insert(groups).values(rows)),
		...chunk(memberRows).map((rows) => db.insert(groupMembers).values(rows)),
	]);
}
