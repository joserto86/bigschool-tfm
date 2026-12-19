import request from "supertest";
import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import { createApp } from "../app";
import { Application } from "express";

const JWT_SECRET = "rate-limit-test-secret-that-is-at-least-32-bytes!!";

describe("Rate limiting (auth endpoints)", () => {
	let app: Application;

	beforeEach(() => {
		vi.stubEnv("JWT_SECRET", JWT_SECRET);
		vi.stubEnv("RATE_LIMIT_WINDOW_SECONDS", "60");
		vi.stubEnv("RATE_LIMIT_MAX_ATTEMPTS", "3");
		vi.stubEnv("RATE_LIMIT_LOCKOUT_SECONDS", "300");
		app = createApp();
	});

	afterEach(() => {
		vi.unstubAllEnvs();
	});

	describe("POST /api/auth/login", () => {
		it("returns 429 after exceeding max failed attempts for the same email", async () => {
			for (let i = 0; i < 3; i += 1) {
				const response = await request(app)
					.post("/api/auth/login")
					.send({ email: "rate-login@example.com", password: "wrong-password" });
				expect(response.status).toBe(401);
				expect(response.body).toMatchObject({
					code: "AUTHENTICATION_FAILED",
					message: "Authentication failed.",
				});
			}

			const response = await request(app)
				.post("/api/auth/login")
				.send({ email: "rate-login@example.com", password: "wrong-password" });

			expect(response.status).toBe(429);
			expect(response.body).toMatchObject({
				code: "RATE_LIMIT_EXCEEDED",
				message: "Too many attempts. Please try again later.",
			});
		});

		it("keeps an independent counter per email", async () => {
			for (let i = 0; i < 3; i += 1) {
				await request(app)
					.post("/api/auth/login")
					.send({ email: "rate-a@example.com", password: "wrong-password" });
			}

			const rateLimited = await request(app)
				.post("/api/auth/login")
				.send({ email: "rate-a@example.com", password: "wrong-password" });
			expect(rateLimited.status).toBe(429);

			const notRateLimited = await request(app)
				.post("/api/auth/login")
				.send({ email: "rate-b@example.com", password: "wrong-password" });
			expect(notRateLimited.status).toBe(401);
		});

		it("includes RateLimit headers on responses", async () => {
			const response = await request(app)
				.post("/api/auth/login")
				.send({ email: "rate-hdr@example.com", password: "wrong-password" });

			expect(response.headers["ratelimit-limit"]).toBeDefined();
			expect(response.headers["ratelimit-remaining"]).toBeDefined();
			expect(response.headers["ratelimit-reset"]).toBeDefined();
		});
	});

	describe("POST /api/auth/register", () => {
		const baseRegistration = {
			name: "Alex",
			surname: "Jugador",
			email: "rate-register@example.com",
			phone: "+34999000111",
			password: "short",
		};

		it("returns 429 after exceeding max failed attempts for the same email", async () => {
			for (let i = 0; i < 3; i += 1) {
				const response = await request(app)
					.post("/api/auth/register")
					.send(baseRegistration);
				expect(response.status).toBe(400);
				expect(response.body).toMatchObject({
					code: "INVALID_REQUEST",
					message: expect.any(String),
				});
			}

			const response = await request(app)
				.post("/api/auth/register")
				.send(baseRegistration);

			expect(response.status).toBe(429);
			expect(response.body).toMatchObject({
				code: "RATE_LIMIT_EXCEEDED",
				message: "Too many attempts. Please try again later.",
			});
		});

		it("keeps an independent counter per email", async () => {
			for (let i = 0; i < 3; i += 1) {
				await request(app)
					.post("/api/auth/register")
					.send({ ...baseRegistration, email: "rate-reg-a@example.com" });
			}

			const rateLimited = await request(app)
				.post("/api/auth/register")
				.send({ ...baseRegistration, email: "rate-reg-a@example.com" });
			expect(rateLimited.status).toBe(429);

			const notRateLimited = await request(app)
				.post("/api/auth/register")
				.send({ ...baseRegistration, email: "rate-reg-b@example.com" });
			expect(notRateLimited.status).toBe(400);
		});
	});

	describe("POST /api/auth/refresh", () => {
		it("returns 429 after exceeding max failed attempts for the same refresh token", async () => {
			const cookie = "refreshToken=invalid-refresh-token";

			for (let i = 0; i < 3; i += 1) {
				const response = await request(app)
					.post("/api/auth/refresh")
					.set("Cookie", cookie);
				expect(response.status).toBe(401);
				expect(response.body).toMatchObject({
					code: "AUTHENTICATION_FAILED",
					message: "Authentication failed.",
				});
			}

			const response = await request(app)
				.post("/api/auth/refresh")
				.set("Cookie", cookie);

			expect(response.status).toBe(429);
			expect(response.body).toMatchObject({
				code: "RATE_LIMIT_EXCEEDED",
				message: "Too many attempts. Please try again later.",
			});
		});

		it("keeps an independent counter per refresh token", async () => {
			const cookieA = "refreshToken=token-a";
			const cookieB = "refreshToken=token-b";

			for (let i = 0; i < 3; i += 1) {
				await request(app)
					.post("/api/auth/refresh")
					.set("Cookie", cookieA);
			}

			const rateLimited = await request(app)
				.post("/api/auth/refresh")
				.set("Cookie", cookieA);
			expect(rateLimited.status).toBe(429);

			const notRateLimited = await request(app)
				.post("/api/auth/refresh")
				.set("Cookie", cookieB);
			expect(notRateLimited.status).toBe(401);
		});
	});
});
