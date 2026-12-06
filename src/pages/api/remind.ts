import { env } from "cloudflare:workers";
import type { APIRoute } from "astro";
import { runRemind } from "../../../match/run.ts";
import { getDb } from "../../db/index.ts";
import { hasBotToken } from "../../lib/auth.ts";

export const prerender = false;

export const POST: APIRoute = async ({ request, url }) => {
	if (!(await hasBotToken(request, env.DISCORD_BOT_TOKEN))) {
		return new Response("Unauthorized", { status: 401 });
	}

	try {
		const result = await runRemind(getDb(env.DB), env, {
			role: url.searchParams.get("role") || undefined,
			force: url.searchParams.get("force") === "true",
		});

		return Response.json(result);
	} catch (error) {
		console.error(error);
		return Response.json({ error: String(error) }, { status: 500 });
	}
};
