import request from "supertest";
import { jwtVerify, SignJWT } from "jose";
import { describe, expect, it, beforeEach, afterEach, vi } from "vitest";
import { createApp } from "../app";
import { Application } from "express";

function expectRefreshCookie(
	cookie: string | undefined,
	expiresAt: string,
): string {
	expect(cookie).toBeDefined();
	if (!cookie) {
		throw new Error("Expected a refresh token cookie.");
	}

	expect(cookie).toMatch(/^refreshToken=[^;]+;/);
	expect(cookie).toMatch(/;\s*HttpOnly/i);
	expect(cookie).toMatch(/;\s*Secure/i);
	expect(cookie).toMatch(/;\s*SameSite=Strict/i);
	expect(cookie).toMatch(/;\s*Path=\/api\/auth/i);

	const cookieExpiresAt = cookie.match(/;\s*Expires=([^;]+)/i)?.[1];
	expect(cookieExpiresAt).toBeDefined();
	if (!cookieExpiresAt) {
		throw new Error("Expected the refresh cookie to have an expiry.");
	}
	expect(Math.floor(new Date(cookieExpiresAt).getTime() / 1000)).toBe(
		Math.floor(new Date(expiresAt).getTime() / 1000),
	);

	return cookie.split(";")[0];
}

describe("Authentication", () => {
	let app: Application;

	beforeEach(() => {
		app = createApp();
	});

	afterEach(() => {
		vi.unstubAllEnvs();
	});
		
	describe("POST /api/auth/login", () => {
		it("returns an access token and sets the refresh token in a secure cookie", async () => {
			const jwtSecret = "test-secret-that-is-at-least-32-bytes-long";
			vi.stubEnv("JWT_SECRET", jwtSecret);
			const loginApp = createApp();

			const response = await request(loginApp)
				.post("/api/auth/login")
				.send({ email: "player@example.com", password: "correct-password" });

			expect(response.status).toBe(200);
			expect(response.body).toMatchObject({
				tokenType: "Bearer",
				expiresIn: Number(process.env.ACCESS_TOKEN_EXPIRES_IN),
				accessToken: expect.any(String),
				refreshTokenExpiresAt: expect.any(String),
			});
			expect(response.body).not.toHaveProperty("refreshToken");

			expectRefreshCookie(
				response.headers["set-cookie"]?.[0],
				response.body.refreshTokenExpiresAt,
			);

			const { payload } = await jwtVerify(
				response.body.accessToken,
				new TextEncoder().encode(jwtSecret),
				{
					issuer: "satispadel-api",
					audience: "satispadel-client",
					algorithms: ["HS256"],
				},
			);
			expect(payload.sub).toBe("test-player");
		});

		it("rejects a request without email and password", async () => {
			const response = await request(app).post("/api/auth/login").send({});

			expect(response.status).toBe(400);
			expect(response.body).toMatchObject({
				code: "INVALID_REQUEST",
				message: expect.any(String),
			});
		});

		it("rejects invalid credentials with a generic authentication error", async () => {
			const response = await request(app)
				.post("/api/auth/login")
				.send({ email: "unknown@example.com", password: "invalid-password" });

			expect(response.status).toBe(401);
			expect(response.body).toMatchObject({
				code: "AUTHENTICATION_FAILED",
				message: "Authentication failed.",
			});
		});
	});

	describe("POST /api/auth/register", () => {
		const registration = {
			name: "Alex",
			surname: "Jugador",
			email: "jugador@example.com",
			phone: "+34999000111",
			password: "secure-password",
		};

		function register(overrides: Record<string, unknown> = {}) {
			return request(app)
				.post("/api/auth/register")
				.send({ ...registration, ...overrides });
		}

		it("creates an inactive non-admin account and returns only public fields", async () => {
			const response = await register({
				name: " Alex ",
				surname: " Jugador ",
				email: " JUGADOR@EXAMPLE.COM ",
				phone: " +34999000111 ",
			});

			expect(response.status).toBe(201);
			expect(response.body).toMatchObject({
				playerId: expect.any(String),
				name: "Alex",
				surname: "Jugador",
				email: "jugador@example.com",
				phone: "+34999000111",
				active: false,
				isAdmin: false,
			});
			expect(Object.keys(response.body).sort()).toEqual(
				[
					"active",
					"email",
					"isAdmin",
					"name",
					"phone",
					"playerId",
					"surname",
				].sort(),
			);
			expect(response.body).not.toHaveProperty("password");
			expect(response.body).not.toHaveProperty("passwordHash");
			expect(response.body).not.toHaveProperty("accessToken");
			expect(response.body).not.toHaveProperty("refreshToken");
			expect(response.headers["set-cookie"]).toBeUndefined();
		});

		it.each(["name", "surname", "email", "phone", "password"])(
			"rejects a request without %s",
			async (field) => {
				const input: Record<string, unknown> = { ...registration };
				delete input[field];

				const response = await request(app)
					.post("/api/auth/register")
					.send(input);

				expect(response.status).toBe(400);
				expect(response.body).toMatchObject({
					code: "INVALID_REQUEST",
					message: expect.any(String),
				});
			},
		);

		it.each([
			["an invalid email address", { email: "not-an-email" }],
			["a password shorter than the minimum", { password: "short" }],
			["a password longer than the maximum", { password: "x".repeat(129) }],
			["a name containing only spaces", { name: "   " }],
			["a surname containing only spaces", { surname: "   " }],
			["a phone containing only spaces", { phone: "   " }],
		])("rejects %s", async (_case, overrides) => {
			const response = await register(overrides);

			expect(response.status).toBe(400);
			expect(response.body).toMatchObject({
				code: "INVALID_REQUEST",
				message: expect.any(String),
			});
		});

		it("rejects fields outside the registration contract", async () => {
			const response = await register({
				active: true,
				isAdmin: true,
				nickname: "unrequested-field",
			});

			expect(response.status).toBe(400);
			expect(response.body).toMatchObject({
				code: "INVALID_REQUEST",
				message: expect.any(String),
			});
		});

		it("rejects an email that is already registered after normalization", async () => {
			const created = await register({ email: " ALEX@EXAMPLE.COM " });
			expect(created.status).toBe(201);

			const duplicate = await register({ email: "alex@example.com" });

			expect(duplicate.status).toBe(409);
			expect(duplicate.body).toMatchObject({
				code: "CONFLICT",
				message: "Email already exists.",
			});
		});

		it("rejects a phone that is already registered after trimming", async () => {
			const created = await register({ phone: " +34999000111 " });
			expect(created.status).toBe(201);

			const duplicate = await register({
				email: "another@example.com",
				phone: "+34999000111",
			});

			expect(duplicate.status).toBe(409);
			expect(duplicate.body).toMatchObject({
				code: "CONFLICT",
				message: "Phone already exists.",
			});
		});

		it("does not allow the newly registered inactive account to log in", async () => {
			const created = await register();
			expect(created.status).toBe(201);

			const login = await request(app).post("/api/auth/login").send({
				email: registration.email,
				password: registration.password,
			});

			expect(login.status).toBe(401);
			expect(login.body).toMatchObject({
				code: "AUTHENTICATION_FAILED",
				message: "Authentication failed.",
			});
		});

		it("allows an administrator to activate the account before login", async () => {
			const jwtSecret = "registration-admin-secret-that-is-at-least-32-bytes";
			vi.stubEnv("JWT_SECRET", jwtSecret);
			const registrationApp = createApp();
			const adminToken = await new SignJWT({ isAdmin: true })
				.setProtectedHeader({ alg: "HS256" })
				.setSubject("registration-admin")
				.setIssuer("satispadel-api")
				.setAudience("satispadel-client")
				.setIssuedAt()
				.setExpirationTime("15m")
				.sign(new TextEncoder().encode(jwtSecret));

			const created = await request(registrationApp)
				.post("/api/auth/register")
				.send(registration);
			expect(created.status).toBe(201);

			const activation = await request(registrationApp)
				.patch(`/api/admin/players/${created.body.playerId}/status`)
				.set("Authorization", `Bearer ${adminToken}`)
				.send({ active: true });

			expect(activation.status).toBe(200);
			expect(activation.body.active).toBe(true);

			const login = await request(registrationApp)
				.post("/api/auth/login")
				.send({
					email: registration.email,
					password: registration.password,
				});
			expect(login.status).toBe(200);
			expect(login.body.accessToken).toEqual(expect.any(String));
		});
	});

	describe("POST /api/auth/password", () => {
		it("requires an authenticated user", async () => {
			const response = await request(app).post("/api/auth/password").send({
				currentPassword: "current-password",
				newPassword: "new-password",
			});

			expect(response.status).toBe(401);
			expect(response.body).toMatchObject({
				code: "AUTHENTICATION_FAILED",
				message: "Authentication failed.",
			});
		});

		it("rejects an invalid access token", async () => {
			const response = await request(app)
				.post("/api/auth/password")
				.set("Authorization", "Bearer invalid-access-token")
				.send({
					currentPassword: "current-password",
					newPassword: "new-password",
				});

			expect(response.status).toBe(401);
			expect(response.body).toMatchObject({
				code: "AUTHENTICATION_FAILED",
				message: "Authentication failed.",
			});
		});
	});

	describe("POST /api/auth/refresh", () => {
		it("rejects a request without a refresh token", async () => {
			const response = await request(app).post("/api/auth/refresh").send({});

			expect(response.status).toBe(401);
			expect(response.body).toMatchObject({
				code: "AUTHENTICATION_FAILED",
				message: "Authentication failed.",
			});
		});

		it("rejects an invalid refresh token", async () => {
			const response = await request(app)
				.post("/api/auth/refresh")
				.set("Cookie", "refreshToken=invalid-refresh-token");

			expect(response.status).toBe(401);
			expect(response.body).toMatchObject({
				code: "AUTHENTICATION_FAILED",
				message: "Authentication failed.",
			});
		});

		it("rotates the refresh cookie without exposing its value in JSON", async () => {
			vi.stubEnv(
				"JWT_SECRET",
				"test-secret-that-is-at-least-32-bytes-long",
			);
			const refreshApp = createApp();
			const loginResponse = await request(refreshApp)
				.post("/api/auth/login")
				.send({
					email: "player@example.com",
					password: "correct-password",
				});
			const originalCookie = expectRefreshCookie(
				loginResponse.headers["set-cookie"]?.[0],
				loginResponse.body.refreshTokenExpiresAt,
			);

			const response = await request(refreshApp)
				.post("/api/auth/refresh")
				.set("Cookie", originalCookie);

			expect(response.status).toBe(200);
			expect(response.body).toMatchObject({
				tokenType: "Bearer",
				expiresIn: Number(process.env.ACCESS_TOKEN_EXPIRES_IN),
				accessToken: expect.any(String),
				refreshTokenExpiresAt: expect.any(String),
			});
			expect(response.body).not.toHaveProperty("refreshToken");

			const rotatedCookie = expectRefreshCookie(
				response.headers["set-cookie"]?.[0],
				response.body.refreshTokenExpiresAt,
			);
			expect(rotatedCookie).not.toBe(originalCookie);

			const reusedTokenResponse = await request(refreshApp)
				.post("/api/auth/refresh")
				.set("Cookie", originalCookie);
			expect(reusedTokenResponse.status).toBe(401);
			expect(reusedTokenResponse.body).toMatchObject({
				code: "AUTHENTICATION_FAILED",
				message: "Authentication failed.",
			});
		});

		it("does not accept a refresh token in the JSON body", async () => {
			vi.stubEnv(
				"JWT_SECRET",
				"test-secret-that-is-at-least-32-bytes-long",
			);
			const refreshApp = createApp();
			const loginResponse = await request(refreshApp)
				.post("/api/auth/login")
				.send({
					email: "player@example.com",
					password: "correct-password",
				});
			const originalCookie = expectRefreshCookie(
				loginResponse.headers["set-cookie"]?.[0],
				loginResponse.body.refreshTokenExpiresAt,
			);
			const refreshToken = originalCookie.slice("refreshToken=".length);

			const response = await request(refreshApp)
				.post("/api/auth/refresh")
				.send({ refreshToken });

			expect(response.status).toBe(401);
			expect(response.body).toMatchObject({
				code: "AUTHENTICATION_FAILED",
				message: "Authentication failed.",
			});
		});
	});

	describe("POST /api/auth/logout", () => {
		async function loginAndGetToken(
			appInstance: Application,
			email = "player@example.com",
			password = "correct-password",
		): Promise<string> {
			vi.stubEnv(
				"JWT_SECRET",
				"test-secret-that-is-at-least-32-bytes-long",
			);
			const loginResponse = await request(appInstance)
				.post("/api/auth/login")
				.send({ email, password });
			expect(loginResponse.status).toBe(200);
			return loginResponse.body.accessToken;
		}

		it("closes the session with a valid access token and returns 204 without body", async () => {
			const logoutApp = createApp();
			const accessToken = await loginAndGetToken(logoutApp);

			const response = await request(logoutApp)
				.post("/api/auth/logout")
				.set("Authorization", `Bearer ${accessToken}`);

			expect(response.status).toBe(204);
			expect(response.body).toEqual({});
			expect(response.body).not.toHaveProperty("message");
			expect(response.body).not.toHaveProperty("accessToken");
			expect(response.body).not.toHaveProperty("refreshToken");
			expect(response.headers["set-cookie"]).toBeUndefined();
		});

		it("rejects a request without an access token", async () => {
			const response = await request(app).post("/api/auth/logout");

			expect(response.status).toBe(401);
			expect(response.body).toMatchObject({
				code: "AUTHENTICATION_FAILED",
				message: "Authentication failed.",
			});
		});

		it("rejects an invalid access token", async () => {
			const response = await request(app)
				.post("/api/auth/logout")
				.set("Authorization", "Bearer invalid-access-token");

			expect(response.status).toBe(401);
			expect(response.body).toMatchObject({
				code: "AUTHENTICATION_FAILED",
				message: "Authentication failed.",
			});
		});

		it("revokes the refresh token so it cannot be used to renew the access token", async () => {
			vi.stubEnv(
				"JWT_SECRET",
				"test-secret-that-is-at-least-32-bytes-long",
			);
			const logoutApp = createApp();
			const loginResponse = await request(logoutApp)
				.post("/api/auth/login")
				.send({ email: "player@example.com", password: "correct-password" });
			expect(loginResponse.status).toBe(200);
			const originalCookie = expectRefreshCookie(
				loginResponse.headers["set-cookie"]?.[0],
				loginResponse.body.refreshTokenExpiresAt,
			);
			const accessToken = loginResponse.body.accessToken;

			const logoutResponse = await request(logoutApp)
				.post("/api/auth/logout")
				.set("Authorization", `Bearer ${accessToken}`);
			expect(logoutResponse.status).toBe(204);

			const refreshResponse = await request(logoutApp)
				.post("/api/auth/refresh")
				.set("Cookie", originalCookie);
			expect(refreshResponse.status).toBe(401);
			expect(refreshResponse.body).toMatchObject({
				code: "AUTHENTICATION_FAILED",
				message: "Authentication failed.",
			});
		});
	});
});
