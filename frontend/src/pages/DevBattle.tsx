// From scratch: development-only page to play Monster Battle with sample
// questions (no AI, no login). Not included in production builds.

import { useState } from "react";
import { DIFFICULTIES } from "../api/games";
import BattleGame from "../templates/battle/BattleGame";
import {
  SAMPLE_BATTLE,
  SAMPLE_BATTLE_TITLE,
} from "../templates/battle/sampleData";

function DevBattle() {
  const [difficulty, setDifficulty] =
    useState<(typeof DIFFICULTIES)[number]>("Easy");
  return (
    <>
      <label>
        Difficulty (dev only){" "}
        <select
          value={difficulty}
          onChange={(e) => setDifficulty(e.target.value as typeof difficulty)}
        >
          {DIFFICULTIES.map((d) => (
            <option key={d}>{d}</option>
          ))}
        </select>
      </label>
      {/* key: changing difficulty starts a fresh game */}
      <BattleGame
        key={difficulty}
        title={SAMPLE_BATTLE_TITLE}
        data={SAMPLE_BATTLE}
        difficulty={difficulty}
      />
    </>
  );
}

export default DevBattle;
