async function digest(value: string): Promise<Uint8Array> {
	const data = new TextEncoder().encode(value);
	return new Uint8Array(await crypto.subtle.digest("SHA-256", data));
}

/**
 * 요청이 봇 토큰을 들고 왔는지 확인한다.
 * 봇 토큰이 있으면 매칭과 리마인드가 하는 일을 Discord API로 직접 할 수 있으므로, 따로 비밀 값을 두지 않는다
 */
export async function hasBotToken(
	request: Request,
	botToken: string | undefined,
): Promise<boolean> {
	// 미리보기처럼 봇 토큰이 없는 배포에서는 아무도 통과시키지 않는다
	if (!botToken) return false;

	const header = request.headers.get("Authorization") ?? "";
	const [given, expected] = await Promise.all([
		digest(header),
		digest(`Bearer ${botToken}`),
	]);

	// 길이가 같은 해시끼리 끝까지 비교해서, 걸린 시간으로 토큰을 짐작하지 못하게 한다
	let difference = 0;
	for (let i = 0; i < expected.length; i++) {
		difference |= given[i] ^ expected[i];
	}
	return difference === 0;
}
