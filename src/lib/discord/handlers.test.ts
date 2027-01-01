import { describe, expect, test } from "bun:test";
import {
	type APIApplicationCommandAutocompleteInteraction,
	ApplicationCommandOptionType,
} from "discord-api-types/v10";
import { handleAutocomplete } from "./handlers.ts";

async function suggest(subcommand: string, value: string) {
	const interaction = {
		data: {
			options: [
				{
					type: ApplicationCommandOptionType.Subcommand,
					name: subcommand,
					options: [
						{
							type: ApplicationCommandOptionType.String,
							name: "role",
							value,
							focused: true,
						},
					],
				},
			],
		},
	} as unknown as APIApplicationCommandAutocompleteInteraction;
	const { data } = (await handleAutocomplete(interaction).json()) as {
		data: { choices: { value: string }[] };
	};
	return data.choices.map((choice) => choice.value);
}

describe("handleAutocomplete", () => {
	test("숨긴 역할은 목록에 보여 주지 않는다", async () => {
		expect(await suggest("join", "")).toEqual(["coffee", "coffee-ui"]);
		expect(await suggest("leave", "")).toEqual(["coffee", "coffee-ui"]);
	});

	test("숨긴 역할은 이름을 입력해도 보여 주지 않는다", async () => {
		expect(await suggest("join", "test")).toEqual([]);
		expect(await suggest("join", "테스트")).toEqual([]);
	});

	test("입력한 글자가 이름이나 표시 이름에 들어간 역할만 보여 준다", async () => {
		expect(await suggest("join", "ui")).toEqual(["coffee-ui"]);
		expect(await suggest("join", "달레 스터디")).toEqual(["coffee"]);
	});
});
