// Implemented from scratch: calls our FastAPI /api/generation-jobs/ endpoints.

// Calls to the backend's game endpoints.

import type { GameQuestion, GeneratedGame } from "../types/questions";
import { API_URL } from "./client";

export const GENRES = ["Trivia", "Monster Battle"] as const;
export const GRADES = ["K", "1", "2", "3", "4", "5", "6"] as const;
export const DIFFICULTIES = ["Easy", "Medium", "Hard"] as const;
// Trivia only: how many questions the teacher can ask for. Must stay within
// MIN_QUESTIONS..MAX_QUESTIONS in backend/games/services.py.
export const QUESTION_COUNTS = [3, 5, 10, 15, 20] as const;
export const DEFAULT_QUESTION_COUNT = 5;

export type NewGame = {
  genre: (typeof GENRES)[number];
  grade: (typeof GRADES)[number];
  difficulty: (typeof DIFFICULTIES)[number];
  name: string; // shown as the game's title
  numQuestions: number; // trivia only
  files: File[];
  existingGameId?: string;
};

// Used in the Generating page's URL until the game is saved and has a real ID.
export const PLACEHOLDER_GAME_ID = "new";

// Error with a message that's safe to show the teacher, and what to try next.
export class GameApiError extends Error {
  suggestion?: string;
  constructor(message: string, suggestion?: string) {
    super(message);
    this.suggestion = suggestion;
  }
}

// The server couldn't be reached at all (rather than replying with an error).
export class NetworkError extends GameApiError {
  constructor() {
    super(
      "Couldn't reach the EduBuild server.",
      "Check your internet connection and that the backend is running, then click Try again.",
    );
  }
}

const TRY_AGAIN = "Wait a moment and click Try again.";

// One step of building a game, e.g. { id: 'writing', label: 'Writing questions' }.
export type GenerationStage = { id: string; label: string };

// What the backend says about a game being built.
export type GenerationJob = {
  status: "running" | "done" | "error";
  stage: string; // id of the current stage (or the one that failed)
  stages: GenerationStage[];
  data?: GeneratedGame; // set when status is 'done'
  // Set when status is 'done': the saved game's ID, or null if it wasn't
  // saved because it failed its automatic play-test.
  gameId?: string | null;
  removedCount?: number;
  message?: string; // set when status is 'error'
  suggestion?: string;
};

// A game saved in the teacher's library, as the backend sends it.
export type SavedGame = {
  id: string;
  name: string;
  genre: string; // "Trivia" or "Monster Battle"
  templateId: string;
  grade: string;
  difficulty: string;
  createdAt: string; // ISO date and time
  version: number;
  questions: GameQuestion[];
  isPublished: boolean;
}

// One row of the library: a saved game without its questions.
export type GameSummary = Omit<SavedGame, "version" | "questions"> & {
  questionCount: number;
};

export type GameVersionSummary = Omit<SavedGame, "questions" | "isPublished"> & {
  questionCount: number;
};

// Sends the lesson files and settings to the backend, which starts building
// the game in the background. Returns the job id to check progress with.
export async function startGenerationJob(
  game: NewGame,
): Promise<{ jobId: string; stages: GenerationStage[] }> {
  if (game.files.length === 0) {
    throw new GameApiError(
      "Please upload a lesson file.",
      "Go back to Create Game and add a PDF, Word, PowerPoint or text file.",
    );
  }

  const form = new FormData();
  // The backend reads every file and combines their text into one lesson.
  for (const file of game.files) form.append("files", file);
  form.append("genre", game.genre);
  form.append("grade", game.grade);
  form.append("difficulty", game.difficulty);
  // Trivia only: Monster Battle always gets enough questions for its 5 waves.
  if (game.genre === "Trivia") {
    form.append("num_questions", String(game.numQuestions));
  }
  form.append("name", game.name);
  if (game.existingGameId) {
    form.append("existing_game_id", game.existingGameId);
  }

  const body = await requestJson(`${API_URL}/api/generation-jobs/`, {
    method: "POST",
    body: form,
  });
  if (typeof body.job_id !== "string") {
    throw new GameApiError(
      "The server sent back an unexpected answer.",
      TRY_AGAIN,
    );
  }
  const stages = Array.isArray(body.stages)
    ? (body.stages as GenerationStage[])
    : [];
  return { jobId: body.job_id, stages };
}

// Asks which stage a game is on. The Generating page calls this every second.
export async function getGenerationJob(jobId: string): Promise<GenerationJob> {
  const body = await requestJson(
    `${API_URL}/api/generation-jobs/${encodeURIComponent(jobId)}`,
  );
  const job: GenerationJob = {
    status: body.status as GenerationJob["status"],
    stage: String(body.stage ?? ""),
    stages: Array.isArray(body.stages)
      ? (body.stages as GenerationStage[])
      : [],
    message: body.message as string | undefined,
    suggestion: body.suggestion as string | undefined,
  };
  if (job.status === "done") {
    if (!Array.isArray(body.questions)) {
      throw new GameApiError(
        "The server sent back an unexpected answer.",
        TRY_AGAIN,
      );
    }
    job.data = { questions: body.questions as GameQuestion[] };
    job.gameId = typeof body.game_id === "string" ? body.game_id : null;
    const checks = body.checks as { removed?: unknown } | undefined;
    job.removedCount =
      typeof checks?.removed === "number" ? checks.removed : 0;
  }
  return job;
}

// The logged-in teacher's saved games, newest first.
export async function listGames(): Promise<GameSummary[]> {
  const body = await requestJson(`${API_URL}/api/games`);
  if (!Array.isArray(body.games)) {
    throw new GameApiError("The server sent back an unexpected answer.", TRY_AGAIN);
  }
  return (body.games as Record<string, unknown>[]).map((row) => ({
    ...toGameBasics(row),
    questionCount: Number(row.question_count ?? 0),
  }));
}

// One saved game with its questions. Needs no login, so students can play it.
export async function fetchGame(gameId: string): Promise<SavedGame> {
  const body = await requestJson(
    `${API_URL}/api/games/${encodeURIComponent(gameId)}`,
  );
  return toSavedGame(body);
}

export async function listGameVersions(
  gameId: string,
): Promise<GameVersionSummary[]> {
  const body = await requestJson(
    `${API_URL}/api/games/${encodeURIComponent(gameId)}/versions`,
  );
  if (!Array.isArray(body.versions)) {
    throw new GameApiError("The server sent back an unexpected answer.", TRY_AGAIN);
  }
  return (body.versions as Record<string, unknown>[]).map((version) => ({
    ...toGameBasics(version),
    version: Number(version.number),
    questionCount: Number(version.question_count ?? 0),
  }));
}

export async function fetchGameVersion(
  gameId: string,
  version: number,
): Promise<SavedGame> {
  const body = await requestJson(
    `${API_URL}/api/games/${encodeURIComponent(gameId)}/versions/${version}`,
  );
  return toSavedGame(body);
}

export async function restoreGameVersion(
  gameId: string,
  version: number,
): Promise<SavedGame> {
  const body = await requestJson(
    `${API_URL}/api/games/${encodeURIComponent(gameId)}/versions/${version}/restore`,
    { method: "POST" },
  );
  return toSavedGame(body);
}

export async function setGamePublished(
  gameId: string,
  published: boolean,
): Promise<void> {
  await requestJson(
    `${API_URL}/api/games/${encodeURIComponent(gameId)}/publication`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ published }),
    },
  );
}

// Saves the teacher's edited questions as the game's next version. The backend
// play-tests them first and refuses (with a message) if the test fails.
export async function saveQuestions(
  gameId: string,
  questions: GameQuestion[],
): Promise<SavedGame> {
  const body = await requestJson(
    `${API_URL}/api/games/${encodeURIComponent(gameId)}/questions`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ questions }),
    },
  );
  return toSavedGame(body);
}

function toSavedGame(body: Record<string, unknown>): SavedGame {
  const game = body.game as Record<string, unknown> | undefined;
  if (!game || !Array.isArray(game.questions)) {
    throw new GameApiError("The server sent back an unexpected answer.", TRY_AGAIN);
  }
  return {
    ...toGameBasics(game),
    version: Number(game.version ?? 1),
    questions: game.questions as GameQuestion[],
  };
}

// Deletes one of the teacher's games. Its share link stops working.
export async function deleteGame(gameId: string): Promise<void> {
  await requestJson(`${API_URL}/api/games/${encodeURIComponent(gameId)}`, {
    method: "DELETE",
  });
}

// The backend's snake_case game fields, in the names the frontend uses.
function toGameBasics(game: Record<string, unknown>) {
  return {
    id: String(game.id),
    name: String(game.name ?? ""),
    genre: String(game.genre ?? "Trivia"),
    templateId: String(game.template_id ?? "trivia"),
    grade: String(game.grade ?? ""),
    difficulty: String(game.difficulty ?? ""),
    createdAt: String(game.created_at ?? ""),
    isPublished: game.is_published === true || game.is_published === 1,
  };
}

// Fetches JSON. Errors from the backend ({ status: "error", message,
// suggestion }) and network failures become GameApiErrors.
async function requestJson(
  url: string,
  init?: RequestInit,
): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    // credentials: send the login cookie; the backend only lets teachers generate.
    response = await fetch(url, { ...init, credentials: "include" });
  } catch {
    throw new NetworkError();
  }
  let body: Record<string, unknown>;
  try {
    body = await response.json();
  } catch {
    throw new GameApiError("Something went wrong on the server.", TRY_AGAIN);
  }
  // A job that failed is a normal (200) reply with status "error"; a bad
  // request or unknown job is a 4xx reply.
  if (!response.ok) {
    throw new GameApiError(
      typeof body.message === "string" ? body.message : "Something went wrong.",
      typeof body.suggestion === "string" ? body.suggestion : TRY_AGAIN,
    );
  }
  return body;
}
