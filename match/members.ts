import type { Participant } from "./types.ts";
import { DISCORD_API_BASE } from "./webhook.ts";

const PAGE_SIZE = 1000;

interface GuildMember {
	user: { id: string; username: string; bot?: boolean };
	roles: string[];
}

/**
 * 서버의 모든 멤버를 가져온다. 봇에 SERVER MEMBERS INTENT가 켜져 있어야 한다
 */
export async function fetchGuildMembers(
	serverId: string,
	botToken: string,
): Promise<GuildMember[]> {
	const members: GuildMember[] = [];
	let after = "0";

	while (true) {
		const res = await fetch(
			`${DISCORD_API_BASE}/guilds/${serverId}/members?limit=${PAGE_SIZE}&after=${after}`,
			{ headers: { Authorization: `Bot ${botToken}` } },
		);
		if (!res.ok) {
			throw new Error(`멤버 조회 실패: ${res.status} ${await res.text()}`);
		}

		const page = (await res.json()) as GuildMember[];
		members.push(...page);
		if (page.length < PAGE_SIZE) return members;
		after = page[page.length - 1].user.id;
	}
}

/**
 * 멤버 가운데 역할을 가진 사람만 고른다. 봇은 뺀다
 */
export function selectParticipants(
	members: GuildMember[],
	roleId: string,
): Participant[] {
	return members
		.filter((member) => member.roles.includes(roleId) && !member.user.bot)
		.map((member) => ({
			id: member.user.id,
			username: member.user.username,
		}));
}
