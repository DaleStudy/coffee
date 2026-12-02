import { loadHistory } from "./matcher.ts";
import { sendReminders } from "./reminder.ts";
import { selectRoles } from "./roles.ts";
import { isReminderDue } from "./schedule.ts";

async function main() {
	const botToken = process.env.DISCORD_BOT_TOKEN;
	if (!botToken) {
		throw new Error("환경변수 DISCORD_BOT_TOKEN가 설정되지 않았습니다.");
	}
	const forceRun = process.env.FORCE_RUN === "true";

	console.log("⏰ 커피챗 리마인드를 시작합니다...\n");
	if (forceRun) {
		console.log("⚡ 수동 실행: 매칭 후 지난 날짜를 확인하지 않습니다.\n");
	}

	for (const role of selectRoles(process.env.MATCH_ROLE)) {
		const history = await loadHistory(role.name);
		const lastMatch = history.matches.at(-1);

		if (!lastMatch?.threads) {
			console.log(`${role.displayName}: 조별 쓰레드 기록이 없어 건너뜁니다.`);
			continue;
		}

		if (!forceRun && !isReminderDue(new Date(lastMatch.date))) {
			console.log(
				`${role.displayName}: 아직 리마인드할 때가 아닙니다. 건너뜁니다. (마지막 매칭: ${lastMatch.date})`,
			);
			continue;
		}

		const sent = await sendReminders(botToken, lastMatch);
		console.log(
			`${role.displayName}: 대화가 없는 ${sent}개 조에 리마인드를 보냈습니다.`,
		);
	}

	console.log("\n✅ 커피챗 리마인드가 완료되었습니다!");
}

main().catch((error) => {
	console.error(error);
	process.exit(1);
});
