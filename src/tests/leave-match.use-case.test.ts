import { describe, expect, it, vi } from "vitest";
import { LeaveMatchUseCase } from "../domain/Match/LeaveMatchUseCase";
import {
	MatchNotFoundError,
	MatchNotOpenError,
	PlayerNotInMatchError,
} from "../domain/Match/error";
import { IMatchRepository } from "../infrastructure/persistence/Match/IMatchRepository";
import { Match } from "../types/match";

function makeMatch(overrides: Partial<Match> = {}): Match {
	return {
		id: "match-1",
		dateTime: new Date(Date.now() + 3600 * 1000).toISOString(),
		status: "OPEN",
		players: [
			{ playerId: "player-1", slot: 1, confirmation: null },
			{ playerId: "player-2", slot: 2, confirmation: null },
		],
		place: null,
		createdAt: new Date(),
		...overrides,
	};
}

class FakeMatchRepository implements IMatchRepository {
	matches = new Map<string, Match>();
	updateCalls: Match[] = [];
	deleteByIdCalls: string[] = [];

	async create(match: Match): Promise<Match> {
		this.matches.set(match.id, match);
		return match;
	}

	async update(match: Match): Promise<Match> {
		this.updateCalls.push(match);
		this.matches.set(match.id, match);
		return match;
	}

	async list(): Promise<Match[]> {
		return Array.from(this.matches.values());
	}

	async findByPlayerIdAfterDateTime(): Promise<Match[]> {
		return [];
	}

	async findById(matchId: string): Promise<Match | undefined> {
		return this.matches.get(matchId);
	}

	async deleteById(matchId: string): Promise<void> {
		this.deleteByIdCalls.push(matchId);
		this.matches.delete(matchId);
	}
}

describe("LeaveMatchUseCase", () => {
	it("throws MatchNotFoundError when the match does not exist", async () => {
		const repository = new FakeMatchRepository();
		const useCase = new LeaveMatchUseCase(repository);

		await expect(
			useCase.execute({ matchId: "missing", playerId: "player-1" }),
		).rejects.toBeInstanceOf(MatchNotFoundError);
	});

	it("throws PlayerNotInMatchError when the player is not registered", async () => {
		const repository = new FakeMatchRepository();
		repository.matches.set("match-1", makeMatch());
		const useCase = new LeaveMatchUseCase(repository);

		await expect(
			useCase.execute({ matchId: "match-1", playerId: "unknown" }),
		).rejects.toBeInstanceOf(PlayerNotInMatchError);
	});

	it("throws MatchNotOpenError when the match is not OPEN", async () => {
		const repository = new FakeMatchRepository();
		repository.matches.set("match-1", makeMatch({ status: "COMPLETED" }));
		const useCase = new LeaveMatchUseCase(repository);

		await expect(
			useCase.execute({ matchId: "match-1", playerId: "player-1" }),
		).rejects.toBeInstanceOf(MatchNotOpenError);
	});

	it("persists the removal via update when more than one player remains", async () => {
		const repository = new FakeMatchRepository();
		repository.matches.set("match-1", makeMatch());
		const useCase = new LeaveMatchUseCase(repository);

		await useCase.execute({ matchId: "match-1", playerId: "player-1" });

		expect(repository.deleteByIdCalls).toEqual([]);
		expect(repository.updateCalls).toHaveLength(1);
		const [updated] = repository.updateCalls;
		expect(updated.players.map((p) => p.playerId)).toEqual(["player-2"]);
	});

	it("deletes the match via deleteById when the last player leaves", async () => {
		const repository = new FakeMatchRepository();
		repository.matches.set(
			"match-1",
			makeMatch({ players: [{ playerId: "player-1", slot: 1, confirmation: null }] }),
		);
		const useCase = new LeaveMatchUseCase(repository);

		await useCase.execute({ matchId: "match-1", playerId: "player-1" });

		expect(repository.updateCalls).toEqual([]);
		expect(repository.deleteByIdCalls).toEqual(["match-1"]);
	});
});
