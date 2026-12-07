import { Database as Sqlite } from "bun:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import { drizzle } from "drizzle-orm/bun-sqlite";
import type { Database } from "../src/db/index.ts";
import * as schema from "../src/db/schema.ts";

const MIGRATIONS_DIR = `${import.meta.dir}/../drizzle`;

/**
 * 마이그레이션을 적용한 메모리 DB를 만든다. 테스트에서 D1 대신 쓴다
 */
export function createTestDb(): Database {
	const sqlite = new Sqlite(":memory:");
	sqlite.run("PRAGMA foreign_keys = ON");
	for (const file of readdirSync(MIGRATIONS_DIR).sort()) {
		if (file.endsWith(".sql")) {
			sqlite.run(readFileSync(`${MIGRATIONS_DIR}/${file}`, "utf8"));
		}
	}

	const db = drizzle(sqlite, { schema });
	// bun:sqlite 드라이버에는 D1의 batch가 없어서 문장을 차례로 실행한다
	const batch = async (queries: PromiseLike<unknown>[]) => {
		const results = [];
		for (const query of queries) results.push(await query);
		return results;
	};
	return Object.assign(db, { batch }) as unknown as Database;
}
