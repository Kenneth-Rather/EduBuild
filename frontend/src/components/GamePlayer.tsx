// From scratch

import { lazy, Suspense } from "react";
import { DIFFICULTIES, type SavedGame } from "../api/games";
import TriviaGame from "../templates/trivia/TriviaGame";
import type { TriviaQuestion } from "../types/trivia";
import type { GameQuestion } from "../types/questions";

// Monster Battle includes the Phaser game engine, so only download it when needed.
const BattleGame = lazy(() => import("../templates/battle/BattleGame"));

// Trivia uses multiple-choice questions only.
const toTriviaQuestions = (questions: GameQuestion[]): TriviaQuestion[] =>
  questions.flatMap(({ question, choices, answer, source }) =>
    choices ? [{ question, choices, answer, source }] : [],
  );

// Shared (via GameStage) by the Game page's Preview tab and the student Play
// page, so the teacher previews exactly what students get (FR-13).
// Picks the template for the game's genre.
function GamePlayer({ game }: { game: SavedGame }) {
  const title = game.name || "Untitled game";

  if (game.genre === "Monster Battle") {
    const difficulty =
      DIFFICULTIES.find((d) => d === game.difficulty) ?? DIFFICULTIES[0];
    return (
      <Suspense fallback={<p>Loading the battle...</p>}>
        <BattleGame
          title={title}
          data={{ questions: game.questions }}
          difficulty={difficulty}
          grade={game.grade}
        />
      </Suspense>
    );
  }
  return (
    <TriviaGame
      title={title}
      data={{ questions: toTriviaQuestions(game.questions) }}
    />
  );
}

export default GamePlayer;
