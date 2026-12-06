import { PrismaClient } from "@prisma/client/extension";
import {
	Player,
	PlayerUpdate,
	PlayerUpdateResult,
	AdminPlayerCreate,
	AdminPlayerListOptions,
} from "../../../types/player";
import {
	AdminPlayerStatusUpdateResult,
	IPlayerRepository,
} from "./IPlayerRepository";
import { Prisma } from "@prisma/client";

export class PrismaPlayerRepository implements IPlayerRepository {
	constructor(private readonly prisma: PrismaClient) { }
	
	async list(options: AdminPlayerListOptions = {}): Promise<Player[]> {
		const where: Prisma.PlayerWhereInput = {
			...(options.name !== undefined && {
				name: { contains: options.name, mode: "insensitive" },
			}),
			...(options.email !== undefined && {
				email: { contains: options.email, mode: "insensitive" },
			}),
			...(options.phone !== undefined && {
				phone: { contains: options.phone, mode: "insensitive" },
			}),
			...(options.active !== undefined && { active: options.active }),
			...(options.isAdmin !== undefined && { isAdmin: options.isAdmin }),
		};
		const sortBy = options.sortBy ?? "name";
		const sortOrder = options.sortOrder ?? "asc";
		const orderBy: Prisma.PlayerOrderByWithRelationInput[] = [
			{ [sortBy]: sortOrder },
			{ id: sortOrder },
		];
		const users = await this.prisma.player.findMany({
			where,
			orderBy,
		});
		return users;
	}

	async findByEmail(email: string): Promise<Player | null> {
		const user = await this.prisma.player.findUnique({
			where: { email: email.trim().toLowerCase() },
		});

		if (!user) return null;
		return user;
	}

	async findByPhone(phone: string): Promise<Player | null> {
		return this.prisma.player.findUnique({
			where: { phone: phone.trim() },
		});
	}

	async findById(playerId: string): Promise<Player | null> {
		const player = await this.prisma.player.findUnique({
			where: { id: playerId, active: true },
		});

		if (!player) return null;
		return player;
	}

	async create(input: AdminPlayerCreate): Promise<Player | null> {
		try {
			const user = await this.prisma.player.create({
				data: {
					name: input.name,
					surname: input.surname,
					nickname: input.nickname,
					position: input.position,
					email: input.email.trim().toLowerCase(),
					passwordHash: input.passwordHash,
					phone: input.phone.trim(),
					active: input.active,
					isAdmin: false,
				},
			});
			return user;
		} catch (error) {
			if (
				error instanceof Prisma.PrismaClientKnownRequestError &&
				error.code === "P2002"
			) {
				return null;
			}
			throw error;
		}
	}

	async update(
		playerId: string,
		update: PlayerUpdate,
	): Promise<PlayerUpdateResult> {
		try {
			const player = await this.prisma.player.update({
				where: { id: playerId },
				data: {
					...(update.name !== undefined && { name: update.name }),
					...(update.surname !== undefined && {
						surname: update.surname,
					}),
					...(update.nickname !== undefined && {
						nickname: update.nickname,
					}),
					...(update.position !== undefined && {
						position: update.position,
					}),
					...(update.email !== undefined && { email: update.email }),
					...(update.phone !== undefined && { phone: update.phone }),
					...(update.isAdmin !== undefined && {
						isAdmin: update.isAdmin,
					}),
					...(update.active !== undefined && {
						active: update.active,
					}),
				},
			});
			return { status: "updated", player };
		} catch (error) {
			if (
				error instanceof Prisma.PrismaClientKnownRequestError &&
				error.code === "P2002"
			) {
				return { status: "conflict" };
			}
			if (
				error instanceof Prisma.PrismaClientKnownRequestError &&
				error.code === "P2025"
			) {
				return { status: "not-found" };
			}
			throw error;
		}
	}

	async updatePlayerStatus(
		playerId: string,
		active: boolean,
	): Promise<AdminPlayerStatusUpdateResult> {
		try {
			const player = await this.prisma.player.update({
				where: { id: playerId },
				data: { active },
			});
			return { status: "updated", player };
		} catch (error) {
			if (
				error instanceof Prisma.PrismaClientKnownRequestError &&
				error.code === "P2025"
			) {
				return { status: "not-found" };
			}
			throw error;
		}
	}

	async deletePlayer(playerId: string): Promise<"deleted" | "not-found"> {
		try {
			await this.prisma.player.delete({ where: { id: playerId } });
			return "deleted";
		} catch (error) {
			if (
				error instanceof Prisma.PrismaClientKnownRequestError &&
				error.code === "P2025"
			) {
				return "not-found";
			}
			throw error;
		}
	}
}
