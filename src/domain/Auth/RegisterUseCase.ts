import { z } from "zod";
import { IPlayerRepository } from "../../infrastructure/persistence/Player/IPlayerRepository";
import { Player } from "../../types/player";
import {
	MAX_PASSWORD_LENGTH,
	MIN_PASSWORD_LENGTH,
} from "./Constants";
import {
	EmailAlreadyExistsError,
	InvalidRegisterRequestError,
	PhoneAlreadyExistsError,
} from "./Error";
import { RegisterInputDto } from "./dto/RegisterInputDto";
import { RegisterResultDto } from "./dto/RegisterResultDto";
import { hashPassword } from "./Util/Password";

const passwordLengthError = `Password must be between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters.`;

const registerSchema = z
	.object({
		name: z.string().trim().min(1, "Name is required."),
		surname: z.string().trim().min(1, "Surname is required."),
		email: z
			.string()
			.trim()
			.toLowerCase()
			.pipe(z.email({ error: "Enter a valid email address." })),
		phone: z.string().trim().min(1, "Phone is required."),
		password: z
			.string()
			.min(MIN_PASSWORD_LENGTH, passwordLengthError)
			.max(MAX_PASSWORD_LENGTH, passwordLengthError),
	})
	.strict();

function toRegisterResult(player: Player): RegisterResultDto {
	if (player.phone === null) {
		throw new Error("A registered player must have a phone number.");
	}

	return {
		playerId: player.id,
		name: player.name,
		surname: player.surname,
		email: player.email,
		phone: player.phone,
		active: player.active,
		isAdmin: player.isAdmin,
	};
}

export class RegisterUseCase {
	constructor(private readonly playerRepository: IPlayerRepository) {}

	async execute(input: RegisterInputDto): Promise<RegisterResultDto> {
		const parsed = registerSchema.safeParse(input);
		if (!parsed.success) {
			throw new InvalidRegisterRequestError(
				parsed.error.issues[0]?.message ?? "The registration request is invalid.",
			);
		}

		const { name, surname, email, phone, password } = parsed.data;
		if (await this.playerRepository.findByEmail(email)) {
			throw new EmailAlreadyExistsError();
		}
		if (await this.playerRepository.findByPhone(phone)) {
			throw new PhoneAlreadyExistsError();
		}

		const player = await this.playerRepository.create({
			name,
			surname,
			nickname: null,
			position: null,
			email,
			passwordHash: await hashPassword(password),
			phone,
			isAdmin: false,
			active: false,
		});

		if (!player) {
			if (await this.playerRepository.findByEmail(email)) {
				throw new EmailAlreadyExistsError();
			}
			if (await this.playerRepository.findByPhone(phone)) {
				throw new PhoneAlreadyExistsError();
			}
			throw new Error("Player creation failed due to an unclassified conflict.");
		}

		return toRegisterResult(player);
	}
}
