// data/<역할>/history.json 의 지난 매칭 기록을 D1에 넣는 SQL을 출력한다.
// 이미 들어간 회차는 건너뛰므로 여러 번 돌려도 된다.
//
//   bun scripts/import-history.ts > history.sql
//   bunx wrangler d1 execute coffee --remote --file history.sql
import rolesConfig from "../data/roles.json";

interface StoredRecord {
	date: string;
	pairs: string[][];
	threads?: (string | null)[];
}

function quote(value: string | null | undefined): string {
	return value == null ? "NULL" : `'${value.replaceAll("'", "''")}'`;
}

const statements: string[] = [];

for (const role of rolesConfig) {
	const file = Bun.file(`data/${role.name}/history.json`);
	if (!(await file.exists())) continue;
	const { matches } = (await file.json()) as { matches: StoredRecord[] };

	const seenOnDate = new Map<string, number>();
	for (const record of matches) {
		// 기록에는 날짜만 있다. 같은 날 여러 번 매칭한 회차의 순서가 남도록 그날의 몇 번째인지를 밀리초로 더한다
		const nth = seenOnDate.get(record.date) ?? 0;
		seenOnDate.set(record.date, nth + 1);
		const matchedAt = new Date(Date.parse(record.date) + nth).toISOString();
		const roundId = `${role.name}:${matchedAt}`;

		statements.push(
			`INSERT OR IGNORE INTO rounds (id, role, matched_at) VALUES (${quote(roundId)}, ${quote(role.name)}, ${quote(matchedAt)});`,
		);
		record.pairs.forEach((members, position) => {
			statements.push(
				`INSERT OR IGNORE INTO groups (round_id, position, thread_id) VALUES (${quote(roundId)}, ${position}, ${quote(record.threads?.[position])});`,
			);
			for (const userId of members) {
				statements.push(
					`INSERT OR IGNORE INTO group_members (round_id, group_position, user_id) VALUES (${quote(roundId)}, ${position}, ${quote(userId)});`,
				);
			}
		});
	}
}

console.log(statements.join("\n"));
