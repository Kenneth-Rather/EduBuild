// React context

import { useRef, useState, type ReactNode } from "react";
import {
  GameApiError,
  getGenerationJob,
  NetworkError,
  startGenerationJob,
  type GenerationJob,
  type NewGame,
} from "../api/games";
import type { GameQuestion } from "../types/questions";
import { CurrentGameContext, type CurrentGame } from "./currentGameContext";

// How often to ask the backend which stage the game is on.
const POLL_EVERY_MS = 1000;
// Give up after this many checks in a row can't reach the server.
const MAX_MISSED_CHECKS = 5;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function CurrentGameProvider({ children }: { children: ReactNode }) {
  const [game, setGame] = useState<CurrentGame | null>(null);
  // Numbers each request so an older, slower one can't overwrite a newer one.
  const latestRequest = useRef(0);

  async function run(request: NewGame) {
    const requestNumber = ++latestRequest.current;
    const isLatest = () => requestNumber === latestRequest.current;
    let stages: CurrentGame["stages"] = [];
    let stage = "";
    setGame({ request, status: "generating", stages, stage });

    try {
      const started = await startGenerationJob(request);
      if (!isLatest()) return;
      stages = started.stages;
      stage = stages[0]?.id ?? "";
      setGame({ request, status: "generating", stages, stage });

      // Check every second until the game is done or has failed.
      let missedChecks = 0;
      for (;;) {
        await wait(POLL_EVERY_MS);
        if (!isLatest()) return;
        let job: GenerationJob;
        try {
          job = await getGenerationJob(started.jobId);
          missedChecks = 0;
        } catch (err) {
          // A brief network blip shouldn't fail the whole game.
          if (
            err instanceof NetworkError &&
            ++missedChecks < MAX_MISSED_CHECKS
          ) {
            continue;
          }
          throw err;
        }
        if (!isLatest()) return;
        stages = job.stages.length > 0 ? job.stages : stages;
        stage = job.stage || stage;

        if (job.status === "done" && job.gameId) {
          setGame({
            request,
            status: "done",
            stages,
            stage,
            data: job.data,
            gameId: job.gameId,
            removedCount: job.removedCount,
          });
          return;
        }
        if (job.status === "done") {
          // Built, but it failed its automatic play-test, so it wasn't saved.
          setGame({
            request,
            status: "error",
            stages,
            stage,
            error:
              "Your game didn't pass its automatic test, so it wasn't saved.",
            suggestion:
              "Click Try again to build it again. If it keeps happening, let the EduBuild team know.",
          });
          return;
        }
        if (job.status === "error") {
          setGame({
            request,
            status: "error",
            stages,
            stage,
            error: job.message ?? "Something went wrong.",
            suggestion: job.suggestion,
          });
          return;
        }
        setGame({ request, status: "generating", stages, stage });
      }
    } catch (err) {
      if (!isLatest()) return;
      setGame({
        request,
        status: "error",
        stages,
        stage,
        error:
          err instanceof GameApiError ? err.message : "Something went wrong.",
        suggestion:
          err instanceof GameApiError
            ? err.suggestion
            : "Wait a moment and click Try again.",
      });
    }
  }

  const store = {
    game,
    startGeneration: (request: NewGame) => void run(request),
    retry: () => {
      if (game) void run(game.request);
    },
    updateQuestions: (questions: GameQuestion[]) => {
      setGame((current) =>
        current?.status === "done"
          ? { ...current, data: { ...current.data, questions } }
          : current,
      );
    },
  };

  return (
    <CurrentGameContext.Provider value={store}>
      {children}
    </CurrentGameContext.Provider>
  );
}
