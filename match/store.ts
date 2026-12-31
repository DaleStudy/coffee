import { and, asc, desc, eq } from "drizzle-orm";
import type { Database } from "../src/db/index.ts";
import {
	type Attendance,
	groupMembers,
	groups,
	rounds,
} from "../src/db/schema.ts";
import type { CheckInRound, MatchHistory, Participant } from "./types.ts";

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

/**
 * 역할의 마지막 회차에서 아직 확인 메시지를 보내지 않은 조를 돌려준다. 쓰레드가 없는 조는 뺀다
 */
export async function loadCheckInRound(
	db: Database,
	roleName: string,
): Promise<CheckInRound | undefined> {
	const [round] = await db
		.select({ id: rounds.id, matchedAt: rounds.matchedAt })
		.from(rounds)
		.where(eq(rounds.role, roleName))
		.orderBy(desc(rounds.matchedAt))
		.limit(1);
	if (!round) return undefined;

	const rows = await db
		.select({
			position: groups.position,
			threadId: groups.threadId,
			checkInSentAt: groups.checkInSentAt,
			userId: groupMembers.userId,
		})
		.from(groups)
		.innerJoin(
			groupMembers,
			and(
				eq(groupMembers.roundId, groups.roundId),
				eq(groupMembers.groupPosition, groups.position),
			),
		)
		.where(eq(groups.roundId, round.id))
		.orderBy(asc(groups.position), asc(groupMembers.userId));

	const pending = new Map<number, CheckInRound["groups"][number]>();
	for (const { position, threadId, checkInSentAt, userId } of rows) {
		if (!threadId || checkInSentAt) continue;
		const group = pending.get(position) ?? {
			position,
			threadId,
			memberIds: [],
		};
		group.memberIds.push(userId);
		pending.set(position, group);
	}

	return {
		id: round.id,
		date: round.matchedAt.slice(0, 10),
		groups: [...pending.values()],
	};
}

/**
 * 조에 확인 메시지를 보냈다고 남긴다
 */
export async function markCheckInSent(
	db: Database,
	roundId: string,
	position: number,
	sentAt: Date = new Date(),
): Promise<void> {
	await db
		.update(groups)
		.set({ checkInSentAt: sentAt.toISOString() })
		.where(and(eq(groups.roundId, roundId), eq(groups.position, position)));
}

/**
 * 조원의 참여 결과를 저장하고 그 회차의 역할 이름을 돌려준다.
 * 쓰레드의 조원이 아니면 아무것도 저장하지 않고 undefined를 돌려준다
 */
export async function saveAttendance(
	db: Database,
	threadId: string,
	userId: string,
	attendance: Attendance,
): Promise<string | undefined> {
	const [member] = await db
		.select({
			roundId: groups.roundId,
			position: groups.position,
			role: rounds.role,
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
		.where(and(eq(groups.threadId, threadId), eq(groupMembers.userId, userId)))
		.limit(1);
	if (!member) return undefined;

	await db
		.update(groupMembers)
		.set({ attendance })
		.where(
			and(
				eq(groupMembers.roundId, member.roundId),
				eq(groupMembers.groupPosition, member.position),
				eq(groupMembers.userId, userId),
			),
		);
	return member.role;
}
