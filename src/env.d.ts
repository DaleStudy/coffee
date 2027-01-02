// 운영 배포에만 붙는 바인딩이다 (cloudflare.config.ts). 미리보기에서는 hasBotToken이 먼저 요청을 막는다
declare namespace Cloudflare {
	interface Env {
		DB: D1Database;
		DISCORD_BOT_TOKEN: string;
	}
}
