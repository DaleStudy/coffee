import { getParticipants } from "./discord.ts";
import { createMatches, loadHistory, saveHistory } from "./matcher.ts";
import { selectRoles } from "./roles.ts";
import { shouldRunToday } from "./schedule.ts";
import { createGroupThreads } from "./webhook.ts";

function getEnvOrThrow(key: string): string {
	const value = process.env[key];
	if (!value) {
		throw new Error(`환경변수 ${key}가 설정되지 않았습니다.`);
	}
	return value;
}

async function main() {
	const dryRun = process.env.DRY_RUN === "true";
	const botToken = dryRun ? "" : getEnvOrThrow("DISCORD_BOT_TOKEN");
	const forceRun = process.env.FORCE_RUN === "true";
	const matchRole = process.env.MATCH_ROLE;

	console.log("☕ 커피챗 매칭을 시작합니다...\n");
	if (dryRun) {
		console.log("🧪 DRY_RUN: 매칭 결과만 출력하고 저장/발표하지 않습니다.\n");
	}
	if (forceRun) {
		console.log("⚡ 수동 실행: 스케줄 체크를 건너뜁니다.\n");
	}

	const targetRoles = selectRoles(matchRole);
	const unannounced: string[] = [];

	if (matchRole) {
		console.log(`🎯 "${matchRole}" 역할만 매칭합니다.\n`);
	}

	for (const role of targetRoles) {
		console.log(`--- [${role.displayName}] 역할 처리 중 ---`);

		// 1. 매칭 이력 로드
		const history = await loadHistory(role.name);
		const lastMatchDate = history.matches.at(-1)?.date;

		// 스케줄 체크 (수동 실행 또는 dry-run 시 건너뜀)
		if (!forceRun && !dryRun) {
			const last = lastMatchDate ? new Date(lastMatchDate) : undefined;
			if (!shouldRunToday(role.schedule, new Date(), last)) {
				console.log(
					`${role.displayName}: 아직 매칭 주기가 되지 않았습니다. 건너뜁니다.${lastMatchDate ? ` (마지막 매칭: ${lastMatchDate})` : ""}`,
				);
				continue;
			}
		}

		// 2. 참여자 목록 조회
		const participants = await getParticipants(role.roleId);
		console.log(
			`${role.displayName}: 참여자 ${participants.length}명 조회 완료`,
		);

		if (participants.length < 2) {
			console.log(
				`${role.displayName}: 참여자가 2명 미만이어서 매칭을 진행할 수 없습니다.`,
			);
			continue;
		}

		// 3. 매칭 생성
		const groups = createMatches(participants, history, {
			groupSize: role.groupSize,
		});
		console.log(`${role.displayName}: ${groups.length}개 조 매칭 완료`);

		if (groups.length === 0) {
			console.log(
				`${role.displayName}: 생성된 매칭이 없어 Discord에 발표하지 않습니다.`,
			);
			continue;
		}

		if (dryRun) {
			const lines = groups.map((group, i) => {
				const names = group.map((p) => p.username).join(", ");
				return `  ${i + 1}. ${names}`;
			});
			console.log(`[DRY_RUN] 매칭 결과:\n${lines.join("\n")}`);
		} else {
			// 4. 조별 쓰레드 생성
			const threads = await createGroupThreads(
				role.channelId,
				botToken,
				groups,
				role.displayName,
			);

			// 5. 매칭 이력 저장 (조별 쓰레드 ID 포함)
			await saveHistory(role.name, history, groups, threads);

			const failed = threads.flatMap((threadId, i) =>
				threadId ? [] : [`${role.displayName} ${i + 1}조`],
			);
			if (failed.length > 0) {
				console.error(
					`${role.displayName}: ❌ ${failed.length}개 조의 매칭 결과를 발표하지 못했습니다.`,
				);
				unannounced.push(...failed);
				continue;
			}
		}

		console.log(`${role.displayName}: ✅ 매칭 완료!`);
	}

	// 이력은 모두 저장한 뒤에 실패로 끝내서, 워크플로 실패 알림으로 운영자가 알게 한다
	if (unannounced.length > 0) {
		throw new Error(
			`매칭 결과를 발표하지 못한 조가 있습니다: ${unannounced.join(", ")}`,
		);
	}

	console.log("\n✅ 모든 역할의 커피챗 매칭이 완료되었습니다!");
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
