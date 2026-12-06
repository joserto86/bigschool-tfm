import { RequestHandler, Router } from "express";
import { ChangePasswordUseCase } from "../../../domain/Auth/ChangePasswordUseCase";
import { LoginUseCase } from "../../../domain/Auth/LoginUseCase";
import { RegisterUseCase } from "../../../domain/Auth/RegisterUseCase";
import { RefreshTokenUseCase } from "../../../domain/Auth/RefreshTokenUseCase";
import { AuthController } from "../controllers/AuthController";
import { IAuthRepository } from "../../persistence/Auth/IAuthRepository";
import { IPlayerRepository } from "../../persistence/Player/IPlayerRepository";

export function createAuthRouter(
	authRepository: IAuthRepository,
	playerRepository: IPlayerRepository,
	signingKey: Uint8Array,
	authenticate: RequestHandler,
): Router {
	const router = Router();

	const loginUseCase = new LoginUseCase(authRepository, playerRepository, signingKey);
	const changePasswordUseCase = new ChangePasswordUseCase(authRepository, playerRepository);
	const refreshTokenUseCase = new RefreshTokenUseCase(
		authRepository,
		signingKey,
	);
	const registerUseCase = new RegisterUseCase(playerRepository);

	const authController = new AuthController(
		loginUseCase,
		changePasswordUseCase,
		refreshTokenUseCase,
		registerUseCase,
	);

	router.post("/login", authController.login);
	router.post("/register", authController.register);
	router.post("/password", authenticate, authController.changePassword);
	router.post("/refresh", authController.refresh);

	return router;
}
