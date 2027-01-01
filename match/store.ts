import { and, asc, desc, eq, isNotNull, isNull, type SQL } from "drizzle-orm";
import type { Database } from "../src/db/index.ts";
import {
	type Attendance,
	groupMembers,
	groups,
	rounds,
} from "../src/db/schema.ts";
import type { CheckInGroup, MatchHistory, Participant } from "./types.ts";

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

async function loadCheckInGroups(
	db: Database,
	condition: SQL | undefined,
): Promise<CheckInGroup[]> {
	const rows = await db
		.select({
			roundId: groups.roundId,
			position: groups.position,
			threadId: groups.threadId,
			messageId: groups.checkInMessageId,
			userId: groupMembers.userId,
		})
		.from(groups)
		.innerJoin(rounds, eq(groups.roundId, rounds.id))
		.innerJoin(
			groupMembers,
			and(
				eq(groupMembers.roundId, groups.roundId),
				eq(groupMembers.groupPosition, groups.position),
			),
		)
		.where(condition)
		.orderBy(
			asc(rounds.matchedAt),
			asc(groups.position),
			asc(groupMembers.userId),
		);

	const byKey = new Map<string, CheckInGroup>();
	for (const { userId, threadId, ...row } of rows) {
		if (!threadId) continue;
		const key = `${row.roundId}/${row.position}`;
		const group = byKey.get(key) ?? { ...row, threadId, memberIds: [] };
		group.memberIds.push(userId);
		byKey.set(key, group);
	}
	return [...byKey.values()];
}

/**
 * 역할의 마지막 회차와 그 회차에서 쓰레드가 있는 조를 돌려준다
 */
export async function loadLastRound(
	db: Database,
	roleName: string,
): Promise<{ date: string; groups: CheckInGroup[] } | undefined> {
	const [round] = await db
		.select({ id: rounds.id, matchedAt: rounds.matchedAt })
		.from(rounds)
		.where(eq(rounds.role, roleName))
		.orderBy(desc(rounds.matchedAt))
		.limit(1);
	if (!round) return undefined;

	return {
		date: round.matchedAt.slice(0, 10),
		groups: await loadCheckInGroups(db, eq(groups.roundId, round.id)),
	};
}

/**
 * 확인 메시지를 보냈지만 아직 투표 결과를 읽지 않은 조를 돌려준다.
 * 마지막 회차만 보지 않으므로, 지난번에 읽지 못한 조도 다시 읽는다
 */
export function loadUnreadCheckIns(
	db: Database,
	roleName: string,
): Promise<CheckInGroup[]> {
	return loadCheckInGroups(
		db,
		and(
			eq(rounds.role, roleName),
			isNotNull(groups.checkInMessageId),
			isNull(groupMembers.attendance),
		),
	);
}

/**
 * 조에 보낸 확인 메시지의 ID를 남긴다
 */
export async function saveCheckInMessage(
	db: Database,
	{ roundId, position }: CheckInGroup,
	messageId: string,
): Promise<void> {
	await db
		.update(groups)
		.set({ checkInMessageId: messageId })
		.where(and(eq(groups.roundId, roundId), eq(groups.position, position)));
}

/**
 * 조원별 참여 결과를 저장한다
 */
export async function saveAttendance(
	db: Database,
	{ roundId, position }: CheckInGroup,
	attendanceByMember: Map<string, Attendance>,
): Promise<void> {
	for (const [userId, attendance] of attendanceByMember) {
		await db
			.update(groupMembers)
			.set({ attendance })
			.where(
				and(
					eq(groupMembers.roundId, roundId),
					eq(groupMembers.groupPosition, position),
					eq(groupMembers.userId, userId),
				),
			);
	}
}
