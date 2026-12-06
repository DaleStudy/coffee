import { env } from "cloudflare:workers";
import type { APIRoute } from "astro";
import { runMatch } from "../../../match/run.ts";
import { getDb } from "../../db/index.ts";
import { hasBotToken } from "../../lib/auth.ts";

export const prerender = false;

export const POST: APIRoute = async ({ request, url }) => {
	if (!(await hasBotToken(request, env.DISCORD_BOT_TOKEN))) {
		return new Response("Unauthorized", { status: 401 });
	}

	try {
		const result = await runMatch(getDb(env.DB), env, {
			role: url.searchParams.get("role") || undefined,
			force: url.searchParams.get("force") === "true",
			dryRun: url.searchParams.get("dry_run") === "true",
		});

		// 발표하지 못한 조가 있으면 실패로 답해서, 호출한 워크플로가 실패로 끝나고 알림이 가게 한다
		return Response.json(result, {
			status: result.unannounced.length > 0 ? 500 : 200,
		});
	} catch (error) {
		console.error(error);
		return Response.json({ error: String(error) }, { status: 500 });
	}
};
