import { IAuthRepository } from "../../infrastructure/persistence/Auth/IAuthRepository";

export class LogoutUseCase {
	constructor(private readonly authRepository: IAuthRepository) {}

	async execute(playerId: string): Promise<void> {
		await this.authRepository.revokeActiveRefreshTokens(playerId);
	}
}
