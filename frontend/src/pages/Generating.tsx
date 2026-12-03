// uses react-router (open source); stage list and spinner from scratch

import { Link, Navigate, useParams } from "react-router";
import Button from "../components/Button";
import type { CurrentGame } from "../game/currentGameContext";
import { useCurrentGame } from "../game/useCurrentGame";
import "./Generating.css";

function Generating() {
  const { id } = useParams();
  const { game, retry } = useCurrentGame();

  if (!game) {
    return (
      <>
        <h1>No game in progress</h1>
        <Link to="/create" className="button-link">
          Create a game
        </Link>
      </>
    );
  }

  if (game.status === "done") {
    return <Navigate to={`/games/${id}`} replace />;
  }

  if (game.status === "error") {
    return (
      <div className="generating">
        <h1>We couldn't build your game</h1>
        <StageList game={game} />
        <div className="generation-error" role="alert">
          <p className="form-error">{game.error}</p>
          {game.suggestion && (
            <p>
              <strong>What to try:</strong> {game.suggestion}
            </p>
          )}
        </div>
        <div className="generating-actions">
          <Button onClick={retry}>Try again</Button>
          <Link to="/create" className="button-link secondary">
            Back to Create Game
          </Link>
        </div>
      </div>
    );
  }

  const current = game.stages.find((s) => s.id === game.stage);
  return (
    <div className="generating">
      <h1>Building your game</h1>
      <StageList game={game} />
      {/* Read out by screen readers each time the stage changes. */}
      <p role="status" className="generating-note">
        {current ? `${current.label}...` : "Sending your lesson files..."} This
        can take a minute.
      </p>
    </div>
  );
}

// Every stage, with ✓ for finished ones, a spinner (or ✗) on the current one,
// and the rest greyed out.
function StageList({ game }: { game: CurrentGame }) {
  if (game.stages.length === 0) {
    return game.status === "generating" ? <div className="spinner" /> : null;
  }
  const currentIndex = game.stages.findIndex((s) => s.id === game.stage);
  return (
    <ol className="stage-list">
      {game.stages.map((stage, index) => {
        const state =
          index < currentIndex
            ? "done"
            : index > currentIndex
              ? "upcoming"
              : game.status === "error"
                ? "failed"
                : "current";
        return (
          <li
            key={stage.id}
            className={`stage stage-${state}`}
            aria-current={state === "current" ? "step" : undefined}
          >
            <span className="stage-icon" aria-hidden="true">
              {state === "done" && "✓"}
              {state === "failed" && "✗"}
              {state === "current" && <span className="spinner" />}
              {state === "upcoming" && index + 1}
            </span>
            {stage.label}
            <span className="visually-hidden">
              {state === "done" && " (finished)"}
              {state === "failed" && " (failed)"}
              {state === "current" && " (in progress)"}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export default Generating;
