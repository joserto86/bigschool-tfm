import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";

describe("Player phone persistence contract", () => {
	it("requires a non-null and unique phone column", () => {
		const phoneField = Prisma.dmmf.datamodel.models
			.find((model) => model.name === "Player")
			?.fields.find((field) => field.name === "phone");

		expect(phoneField).toBeDefined();
		expect(phoneField?.isRequired).toBe(true);
		expect(phoneField?.isUnique).toBe(true);
	});
});
