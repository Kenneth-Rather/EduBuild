// From scratch

import { lazy, Suspense } from "react";
import { useCurrentGame } from "../game/useCurrentGame";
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

// Shared (via GameStage) by the Game page's Preview tab and the student Play page.
// Picks the template for the game's genre.
// Until the backend stores games, it shows the game generated in this tab,
// whatever the ID in the URL.
function GamePlayer({ gameId }: { gameId: string }) {
  void gameId;
  const { game } = useCurrentGame();

  if (game?.status !== "done" || !game.data) {
    return <p>Game not found.</p>;
  }

  const title = game.request.name || "Untitled game";
  if (game.request.genre === "Monster Battle") {
    return (
      <Suspense fallback={<p>Loading the battle...</p>}>
        <BattleGame
          title={title}
          data={game.data}
          difficulty={game.request.difficulty}
        />
      </Suspense>
    );
  }
  return (
    <TriviaGame
      title={title}
      data={{ questions: toTriviaQuestions(game.data.questions) }}
    />
  );
}

export default GamePlayer;
