import { bindings, defineConfig } from "cf/config";

export default defineConfig((ctx) => ({
	accountId: "94480614a6df7731f1e4491bdac5c440",
	worker: {
		name: "coffee",
		compatibilityDate: "2025-02-03",
		entrypoint: "@astrojs/cloudflare/entrypoints/server",
		observability: { enabled: true },
		assets: { htmlHandling: "drop-trailing-slash" },
		// 운영 도메인이 미리보기도 받는다. 미리보기는 pr-<번호>.coffee.dalestudy.com 에 뜬다
		domains: [
			{ hostname: "coffee.dalestudy.com", production: true, previews: true },
		],
		env: {
			DISCORD_PUBLIC_KEY: bindings.text(
				"48f59590c72e1076554a99adeeb47eb678c87b92202b18cfea1b03ce5dbcbf02",
			),
			DISCORD_APPLICATION_ID: bindings.text("1464984307331502092"),
			DISCORD_SERVER_ID: bindings.text("775115965964222492"),
			ASSETS: bindings.assets(),
			// 봇 토큰과 매칭 기록은 미리보기에 붙이지 않는다. 미리보기는 매칭과 리마인드를 돌리지 않는다
			...(ctx.isPreview
				? {}
				: {
						// 배포할 때 GitHub secret에서 넣는다 (.github/workflows/deploy.yml)
						DISCORD_BOT_TOKEN: bindings.secret(),
						DB: bindings.d1({
							name: "coffee",
							id: "8b6a5777-d3c1-439f-bcef-5f18a96a04c1",
						}),
					}),
		},
	},
}));
