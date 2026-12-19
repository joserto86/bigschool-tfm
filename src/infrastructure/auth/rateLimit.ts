import { Request, Response } from "express";
import { rateLimit } from "express-rate-limit";
import { createHash } from "node:crypto";

export interface RateLimitConfig {
	windowMs: number;
	max: number;
	lockoutSeconds: number;
}

export function createRateLimitConfig(): RateLimitConfig {
	return {
		windowMs: Number(process.env.RATE_LIMIT_WINDOW_SECONDS ?? 60) * 1000,
		max: Number(process.env.RATE_LIMIT_MAX_ATTEMPTS ?? 5),
		lockoutSeconds: Number(process.env.RATE_LIMIT_LOCKOUT_SECONDS ?? 300),
	};
}

export function makeEmailKeyGenerator(req: Request): string {
	const email = req.body?.email;
	if (typeof email === "string") {
		return email.trim().toLowerCase();
	}
	return "";
}

export function makeRefreshTokenKeyGenerator(req: Request): string {
	const cookie = req.headers.cookie ?? "";
	const match = cookie.match(/(?:^|;\s*)refreshToken=([^;]+)/);
	const token = match ? match[1] : "";
	return createHash("sha256").update(token).digest("hex");
}

export function rateLimitExceededHandler(_req: Request, res: Response): void {
	res.status(429).json({
		code: "RATE_LIMIT_EXCEEDED",
		message: "Too many attempts. Please try again later.",
	});
}

export interface AuthRateLimiters {
	login: ReturnType<typeof rateLimit>;
	register: ReturnType<typeof rateLimit>;
	refresh: ReturnType<typeof rateLimit>;
}

export function createAuthRateLimiters(
	config: RateLimitConfig,
): AuthRateLimiters {
	const common = {
		windowMs: config.windowMs,
		max: config.max,
		handler: rateLimitExceededHandler,
		standardHeaders: true,
		legacyHeaders: false,
	};

	return {
		login: rateLimit({
			...common,
			keyGenerator: makeEmailKeyGenerator,
		}),
		register: rateLimit({
			...common,
			keyGenerator: makeEmailKeyGenerator,
		}),
		refresh: rateLimit({
			...common,
			keyGenerator: makeRefreshTokenKeyGenerator,
		}),
	};
}
