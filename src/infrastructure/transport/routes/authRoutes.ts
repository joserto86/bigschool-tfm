import { RequestHandler, Router } from "express";
import { ChangePasswordUseCase } from "../../../domain/Auth/ChangePasswordUseCase";
import { LoginUseCase } from "../../../domain/Auth/LoginUseCase";
import { LogoutUseCase } from "../../../domain/Auth/LogoutUseCase";
import { RegisterUseCase } from "../../../domain/Auth/RegisterUseCase";
import { RefreshTokenUseCase } from "../../../domain/Auth/RefreshTokenUseCase";
import { AuthController } from "../controllers/AuthController";
import { IAuthRepository } from "../../persistence/Auth/IAuthRepository";
import { IPlayerRepository } from "../../persistence/Player/IPlayerRepository";
import { createRateLimitConfig, createAuthRateLimiters } from "../../auth/rateLimit";

export function createAuthRouter(
	authRepository: IAuthRepository,
	playerRepository: IPlayerRepository,
	signingKey: Uint8Array,
	authenticate: RequestHandler,
): Router {
	const config = createRateLimitConfig();
	const { login, register, refresh } = createAuthRateLimiters(config);

	const router = Router();

	const loginUseCase = new LoginUseCase(authRepository, playerRepository, signingKey);
	const changePasswordUseCase = new ChangePasswordUseCase(authRepository, playerRepository);
	const refreshTokenUseCase = new RefreshTokenUseCase(
		authRepository,
		signingKey,
	);
	const registerUseCase = new RegisterUseCase(playerRepository);
	const logoutUseCase = new LogoutUseCase(authRepository);

	const authController = new AuthController(
		loginUseCase,
		changePasswordUseCase,
		refreshTokenUseCase,
		registerUseCase,
		logoutUseCase,
	);

	router.post("/login", login, authController.login);
	router.post("/register", register, authController.register);
	router.post("/password", authenticate, authController.changePassword);
	router.post("/logout", authenticate, authController.logout);
	router.post("/refresh", refresh, authController.refresh);

	return router;
}
