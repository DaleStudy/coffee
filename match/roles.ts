import rolesConfig from "../data/roles.json";
import type { RoleConfig } from "./types.ts";

const roles = rolesConfig as RoleConfig[];

/**
 * 처리할 역할 목록. 이름을 주면 그 역할만, 없으면 전체를 돌려준다
 */
export function selectRoles(name?: string): RoleConfig[] {
	if (!name) return roles;

	const selected = roles.filter((r) => r.name === name);
	if (selected.length === 0) {
		throw new Error(
			`역할 "${name}"을(를) 찾을 수 없습니다. 사용 가능한 역할: ${roles.map((r) => r.name).join(", ")}`,
		);
	}
	return selected;
}
