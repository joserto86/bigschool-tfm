export class InvalidPasswordRequestError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "InvalidPasswordRequestError";
	}
}

export class InvalidLoginRequestError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "InvalidLoginRequestError";
	}
}

export class AuthenticationFailedError extends Error {
  constructor() {
    super("Authentication failed.");
    this.name = "AuthenticationFailedError";
  }
}

export class InvalidRegisterRequestError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "InvalidRegisterRequestError";
	}
}

export class EmailAlreadyExistsError extends Error {
	constructor() {
		super("Email already exists.");
		this.name = "EmailAlreadyExistsError";
	}
}

export class PhoneAlreadyExistsError extends Error {
	constructor() {
		super("Phone already exists.");
		this.name = "PhoneAlreadyExistsError";
	}
}

export class RateLimitExceededError extends Error {
	constructor() {
		super("Too many attempts. Please try again later.");
		this.name = "RateLimitExceededError";
	}
}