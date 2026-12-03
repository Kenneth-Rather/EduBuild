// From scratch: the game exactly as students see it, plus a full-screen button
// for interactive boards and projectors. Used by both the teacher's Preview tab
// and the student Play page, so the preview runs the same game files.

import { useEffect, useRef, useState } from "react";
import type { SavedGame } from "../api/games";
import GamePlayer from "./GamePlayer";
import "./GameStage.css";

function GameStage({ game }: { game: SavedGame }) {
  const stage = useRef<HTMLDivElement>(null);
  const [isFull, setIsFull] = useState(false);
  // Some browsers (e.g. iPhone Safari) can't make a page element full screen.
  const canGoFull = document.fullscreenEnabled;

  // Track full screen however it ends (our button, Esc, or the browser's own UI).
  useEffect(() => {
    const onChange = () =>
      setIsFull(document.fullscreenElement === stage.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  function toggleFullScreen() {
    if (isFull) {
      void document.exitFullscreen();
    } else {
      // Fails quietly if the browser says no (e.g. not from a click).
      stage.current?.requestFullscreen().catch(() => undefined);
    }
  }

  return (
    <div ref={stage} className={`game-stage ${isFull ? "is-full" : ""}`}>
      {canGoFull && (
        <div className="game-stage-bar">
          {isFull && <span className="game-stage-hint">Press Esc to exit</span>}
          <button
            type="button"
            className="game-stage-full"
            onClick={toggleFullScreen}
            aria-pressed={isFull}
          >
            {isFull ? "Exit full screen" : "⛶ Full screen"}
          </button>
        </div>
      )}
      <GamePlayer game={game} />
    </div>
  );
}

export default GameStage;
