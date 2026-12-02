// Implemented from scratch: calls our FastAPI /api/generation-jobs/ endpoints.

// Calls to the backend's game endpoints.

import type { TriviaGameData, TriviaQuestion } from "../types/trivia";
import { getStoredUsername } from "./auth";
import { API_URL } from "./client";

export const GENRES = ["Trivia"] as const;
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
};

// Placeholder until the backend stores games and gives them real IDs.
export const PLACEHOLDER_GAME_ID = "1";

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
  data?: TriviaGameData; // set when status is 'done'
  message?: string; // set when status is 'error'
  suggestion?: string;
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
  form.append("grade", game.grade);
  form.append("difficulty", game.difficulty);
  form.append("num_questions", String(game.numQuestions));
  form.append("name", game.name);
  form.append("username", getStoredUsername());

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
    job.data = { questions: body.questions as TriviaQuestion[] };
  }
  return job;
}

// Fetches JSON. Errors from the backend ({ status: "error", message,
// suggestion }) and network failures become GameApiErrors.
async function requestJson(
  url: string,
  init?: RequestInit,
): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(url, init);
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

// Asks the AI to change a game, in the teacher's own words.
// TODO: the backend has no edit endpoint yet; this pretends it worked.
export async function requestGameEdit(
  gameId: string,
  request: string,
): Promise<void> {
  void gameId;
  void request;
}
