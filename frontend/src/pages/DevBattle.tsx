// From scratch: development-only page to play Monster Battle with sample
// questions (no AI, no login). Not included in production builds.

import { useState } from "react";
import { DIFFICULTIES, GRADES } from "../api/games";
import BattleGame from "../templates/battle/BattleGame";
import {
  SAMPLE_BATTLE,
  SAMPLE_BATTLE_TITLE,
} from "../templates/battle/sampleData";

function DevBattle() {
  const [difficulty, setDifficulty] =
    useState<(typeof DIFFICULTIES)[number]>("Easy");
  const [grade, setGrade] = useState<string>("3");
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
      </label>{" "}
      <label>
        Grade{" "}
        <select value={grade} onChange={(e) => setGrade(e.target.value)}>
          {GRADES.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
      </label>
      {/* key: changing a setting starts a fresh game */}
      <BattleGame
        key={`${difficulty}-${grade}`}
        grade={grade}
        title={SAMPLE_BATTLE_TITLE}
        data={SAMPLE_BATTLE}
        difficulty={difficulty}
      />
    </>
  );
}

export default DevBattle;
