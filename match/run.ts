import type { Database } from "../src/db/index.ts";
import { sendCheckIn } from "./check-in.ts";
import { createMatches } from "./matcher.ts";
import { fetchGuildMembers, selectParticipants } from "./members.ts";
import { sendReminders } from "./reminder.ts";
import { selectRoles } from "./roles.ts";
import { isCheckInDue, isReminderDue, shouldRunToday } from "./schedule.ts";
import {
	loadCheckInRound,
	loadHistory,
	markCheckInSent,
	saveRound,
} from "./store.ts";
import { createGroupThreads } from "./webhook.ts";

export interface DiscordEnv {
	DISCORD_BOT_TOKEN: string;
	DISCORD_SERVER_ID: string;
}

export interface RunOptions {
	/** 이 역할만 처리한다. 없으면 전체 */
	role?: string;
	/** 날짜 조건을 확인하지 않는다 (수동 실행) */
	force?: boolean;
}

export interface RunResult {
	/** 실행 과정을 적은 줄들. 호출한 쪽에서 그대로 보여 준다 */
	log: string[];
}

export interface MatchResult extends RunResult {
	/** 매칭 결과를 발표하지 못한 조 (예: "달레 스터디 커피챗 2조") */
	unannounced: string[];
}

export interface CheckInResult extends RunResult {
	/** 확인 메시지를 보내지 못한 조 (예: "달레 스터디 커피챗 2조") */
	unsent: string[];
}

function createLog(): { log: string[]; say: (line: string) => void } {
	const log: string[] = [];
	return {
		log,
		say: (line) => {
			console.log(line);
			log.push(line);
		},
	};
}

/**
 * 매칭할 때가 된 역할을 매칭하고, 조별 쓰레드로 발표한 뒤 회차를 저장한다.
 * dryRun이면 매칭 결과만 돌려주고 발표와 저장은 하지 않는다
 */
export async function runMatch(
	db: Database,
	env: DiscordEnv,
	{ role, force = false, dryRun = false }: RunOptions & { dryRun?: boolean },
): Promise<MatchResult> {
	const { log, say } = createLog();
	const unannounced: string[] = [];
	let members: Awaited<ReturnType<typeof fetchGuildMembers>> | undefined;

	for (const config of selectRoles(role)) {
		const history = await loadHistory(db, config.name);
		const lastMatchDate = history.matches.at(-1)?.date;

		if (!force && !dryRun) {
			const last = lastMatchDate ? new Date(lastMatchDate) : undefined;
			if (!shouldRunToday(config.schedule, new Date(), last)) {
				say(
					`${config.displayName}: 아직 매칭 주기가 되지 않았습니다. 건너뜁니다.${lastMatchDate ? ` (마지막 매칭: ${lastMatchDate})` : ""}`,
				);
				continue;
			}
		}

		members ??= await fetchGuildMembers(
			env.DISCORD_SERVER_ID,
			env.DISCORD_BOT_TOKEN,
		);
		const participants = selectParticipants(members, config.roleId);
		if (participants.length < 2) {
			say(
				`${config.displayName}: 참여자가 ${participants.length}명이어서 매칭을 진행할 수 없습니다.`,
			);
			continue;
		}

		const groups = createMatches(participants, history, {
			groupSize: config.groupSize,
		});
		if (groups.length === 0) {
			say(`${config.displayName}: 생성된 매칭이 없어 발표하지 않습니다.`);
			continue;
		}

		if (dryRun) {
			const lines = groups.map(
				(group, i) => `  ${i + 1}. ${group.map((p) => p.username).join(", ")}`,
			);
			say(`${config.displayName}: [dry run] 매칭 결과\n${lines.join("\n")}`);
			continue;
		}

		const threads = await createGroupThreads(
			config.channelId,
			env.DISCORD_BOT_TOKEN,
			groups,
			config.displayName,
		);
		await saveRound(db, config.name, groups, threads);

		const failed = threads.flatMap((threadId, i) =>
			threadId ? [] : [`${config.displayName} ${i + 1}조`],
		);
		unannounced.push(...failed);
		say(
			failed.length > 0
				? `${config.displayName}: ❌ ${groups.length}개 조 가운데 ${failed.length}개 조의 매칭 결과를 발표하지 못했습니다.`
				: `${config.displayName}: ✅ ${groups.length}개 조 매칭 완료`,
		);
	}

	return { log, unannounced };
}

/**
 * 마지막 회차의 조별 쓰레드 가운데 대화가 없는 곳에 리마인드를 보낸다
 */
export async function runRemind(
	db: Database,
	env: DiscordEnv,
	{ role, force = false }: RunOptions,
): Promise<RunResult> {
	const { log, say } = createLog();

	for (const config of selectRoles(role)) {
		const lastMatch = (await loadHistory(db, config.name)).matches.at(-1);
		if (!lastMatch) {
			say(`${config.displayName}: 매칭 기록이 없어 건너뜁니다.`);
			continue;
		}

		if (!force && !isReminderDue(new Date(lastMatch.date))) {
			say(
				`${config.displayName}: 아직 리마인드할 때가 아닙니다. 건너뜁니다. (마지막 매칭: ${lastMatch.date})`,
			);
			continue;
		}

		const sent = await sendReminders(env.DISCORD_BOT_TOKEN, lastMatch);
		say(
			`${config.displayName}: 대화가 없는 ${sent}개 조에 리마인드를 보냈습니다.`,
		);
	}

	return { log };
}

/**
 * 다음 매칭을 1주 앞둔 역할의 조별 쓰레드에 커피챗을 했는지 묻는 확인 메시지를 보낸다.
 * 이미 보낸 조는 건너뛰므로, 일부가 실패하면 다시 실행해도 된다
 */
export async function runCheckIn(
	db: Database,
	env: DiscordEnv,
	{ role, force = false }: RunOptions,
): Promise<CheckInResult> {
	const { log, say } = createLog();
	const unsent: string[] = [];

	for (const config of selectRoles(role)) {
		const round = await loadCheckInRound(db, config.name);
		if (!round) {
			say(`${config.displayName}: 매칭 기록이 없어 건너뜁니다.`);
			continue;
		}

		if (!force && !isCheckInDue(config.schedule, new Date(round.date))) {
			say(
				`${config.displayName}: 확인 메시지를 보낼 때가 아닙니다. 건너뜁니다. (마지막 매칭: ${round.date})`,
			);
			continue;
		}

		let sent = 0;
		for (const group of round.groups) {
			const name = `${config.displayName} ${group.position + 1}조`;
			try {
				await sendCheckIn(env.DISCORD_BOT_TOKEN, group);
				await markCheckInSent(db, round.id, group.position);
				sent++;
			} catch (error) {
				console.error(`${name} 확인 메시지 전송 중 오류 발생:`, error);
				unsent.push(name);
			}
		}
		say(
			sent < round.groups.length
				? `${config.displayName}: ❌ ${round.groups.length}개 조 가운데 ${round.groups.length - sent}개 조에 확인 메시지를 보내지 못했습니다.`
				: `${config.displayName}: ✅ ${sent}개 조에 확인 메시지를 보냈습니다.`,
		);
	}

	return { log, unsent };
}
