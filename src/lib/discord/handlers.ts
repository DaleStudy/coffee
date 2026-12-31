import {
	type APIApplicationCommandAutocompleteInteraction,
	type APIChatInputApplicationCommandInteraction,
	type APIMessageComponentInteraction,
	ApplicationCommandOptionType,
	InteractionResponseType,
	MessageFlags,
} from "discord-api-types/v10";
import rolesConfig from "../../../data/roles.json";
import type { RoleConfig } from "../../../data/types.ts";
import { parseAttendance } from "../../../match/check-in.ts";
import { saveAttendance } from "../../../match/store.ts";
import type { Database } from "../../db/index.ts";
import type { Attendance } from "../../db/schema.ts";
import { addRole, removeRole } from "./discord-api.ts";

interface Env {
	DISCORD_BOT_TOKEN: string;
	DISCORD_SERVER_ID: string;
}

export function handleAutocomplete(
	interaction: APIApplicationCommandAutocompleteInteraction,
): Response {
	const subcommand = interaction.data.options?.find(
		(opt) => opt.type === ApplicationCommandOptionType.Subcommand,
	);

	const focusedOption =
		subcommand?.type === ApplicationCommandOptionType.Subcommand
			? subcommand.options?.find((opt) => "focused" in opt && opt.focused)
			: undefined;

	const query = (
		focusedOption && "value" in focusedOption ? String(focusedOption.value) : ""
	).toLowerCase();

	const choices = (rolesConfig as RoleConfig[])
		.filter(
			(role) =>
				role.name.toLowerCase().includes(query) ||
				role.displayName.toLowerCase().includes(query),
		)
		.slice(0, 25)
		.map((role) => ({
			name: role.displayName,
			value: role.name,
		}));

	return Response.json({
		type: InteractionResponseType.ApplicationCommandAutocompleteResult,
		data: { choices },
	});
}

export async function handleCommand(
	interaction: APIChatInputApplicationCommandInteraction,
	env: Env,
): Promise<Response> {
	const subcommand = interaction.data.options?.find(
		(opt) => opt.type === ApplicationCommandOptionType.Subcommand,
	);

	if (!subcommand) {
		return ephemeral("알 수 없는 명령어입니다.");
	}

	const userId = interaction.member?.user?.id ?? interaction.user?.id;
	if (!userId) {
		return ephemeral("사용자 정보를 확인할 수 없습니다.");
	}

	// role 옵션 추출
	const roleOption =
		subcommand.type === ApplicationCommandOptionType.Subcommand
			? subcommand.options?.find(
					(opt) =>
						opt.type === ApplicationCommandOptionType.String &&
						opt.name === "role",
				)
			: undefined;

	const roleName =
		roleOption && "value" in roleOption ? String(roleOption.value) : undefined;

	if (!roleName) {
		return ephemeral("역할을 선택해주세요.");
	}

	const roleConfig = (rolesConfig as RoleConfig[]).find(
		(r) => r.name === roleName,
	);
	if (!roleConfig) {
		return ephemeral("존재하지 않는 역할입니다.");
	}

	switch (subcommand.name) {
		case "join":
			return handleJoin(userId, roleConfig, env);
		case "leave":
			return handleLeave(userId, roleConfig, env);
		default:
			return ephemeral("알 수 없는 명령어입니다.");
	}
}

async function handleJoin(
	userId: string,
	role: RoleConfig,
	env: Env,
): Promise<Response> {
	try {
		await addRole(
			env.DISCORD_BOT_TOKEN,
			env.DISCORD_SERVER_ID,
			userId,
			role.roleId,
		);
		return ephemeral(
			`☕ ${role.displayName}에 참여했습니다! 다음 매칭을 기다려주세요.`,
		);
	} catch {
		return ephemeral(
			"참여 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요.",
		);
	}
}

async function handleLeave(
	userId: string,
	role: RoleConfig,
	env: Env,
): Promise<Response> {
	try {
		await removeRole(
			env.DISCORD_BOT_TOKEN,
			env.DISCORD_SERVER_ID,
			userId,
			role.roleId,
			"커피챗 탈퇴 (/coffee leave)",
		);
		return ephemeral(
			`👋 ${role.displayName} 참여를 중단했습니다. 언제든 다시 참여할 수 있습니다!`,
		);
	} catch {
		return ephemeral(
			"탈퇴 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요.",
		);
	}
}

const ATTENDANCE_REPLIES: Record<Exclude<Attendance, "left">, string> = {
	met: "✅ 커피챗을 했다고 남겼어요. 알려 주셔서 고마워요!",
	later: "⏳ 이번 주에 한다고 남겼어요. 커피챗을 하고 나면 ✅ 를 눌러 주세요!",
	excused: "🙏 이번엔 못 했다고 남겼어요. 다음 매칭에서 만나요!",
};

/**
 * 확인 메시지의 버튼을 누른 조원의 참여 결과를 저장한다. "그만할래요"면 역할도 바로 뺀다
 */
export async function handleComponent(
	interaction: APIMessageComponentInteraction,
	db: Database,
	env: Env,
): Promise<Response> {
	const attendance = parseAttendance(interaction.data.custom_id);
	if (!attendance) {
		return ephemeral("알 수 없는 버튼입니다.");
	}

	const userId = interaction.member?.user.id;
	if (!userId) {
		return ephemeral("사용자 정보를 확인할 수 없습니다.");
	}

	try {
		const roleName = await saveAttendance(
			db,
			interaction.channel.id,
			userId,
			attendance,
		);
		if (!roleName) {
			return ephemeral("이 조의 조원만 응답할 수 있습니다.");
		}
		if (attendance !== "left") {
			return ephemeral(ATTENDANCE_REPLIES[attendance]);
		}

		const role = (rolesConfig as RoleConfig[]).find((r) => r.name === roleName);
		if (!role) {
			throw new Error(`역할 "${roleName}"을(를) 찾을 수 없습니다.`);
		}
		await removeRole(
			env.DISCORD_BOT_TOKEN,
			env.DISCORD_SERVER_ID,
			userId,
			role.roleId,
			"커피챗 탈퇴 (확인 메시지)",
		);
		return ephemeral(
			`👋 ${role.displayName} 참여를 중단했습니다. \`/coffee join\`으로 언제든 다시 참여할 수 있습니다!`,
		);
	} catch (error) {
		console.error("참여 결과 처리 중 오류 발생:", error);
		return ephemeral(
			"응답을 처리하는 중 오류가 발생했습니다. 잠시 후 다시 눌러 주세요.",
		);
	}
}

function ephemeral(content: string): Response {
	return Response.json({
		type: InteractionResponseType.ChannelMessageWithSource,
		data: {
			content,
			flags: MessageFlags.Ephemeral,
		},
	});
}
