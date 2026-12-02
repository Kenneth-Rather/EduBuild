// From scratch: Monster Battle — survive 5 waves of monsters by answering questions.
// The arena (Phaser) draws and moves things; this component runs the rules.

import { useCallback, useEffect, useRef, useState } from "react";
import type { GameQuestion, GeneratedGame } from "../../types/questions";
import Arena from "./arena/Arena";
import { ArenaBridge, type ArenaEvent, type MonsterSpec } from "./bridge";
import QuestionPanel, { type AnswerResult } from "./QuestionPanel";
import { QuestionDeck } from "./questionDeck";
import {
  type ChestReward,
  CRITICAL_MS,
  DIFFICULTY,
  FREEZE_EVERY,
  FREEZE_MS,
  HEAL_AMOUNT,
  HEAL_EVERY,
  MAX_HP,
  MONSTERS,
  WAVES,
  type Difficulty,
  type MonsterKind,
} from "./rules";
import { THEME } from "./themePack";
import "./BattleGame.css";

interface BattleGameProps {
  title: string;
  data: GeneratedGame;
  difficulty: Difficulty;
}

type Phase = "start" | "playing" | "won" | "lost";

// The fight with the monster that reached the hero.
interface Fight {
  kind: MonsterKind;
  question: GameQuestion;
  startedAt: number;
  result?: AnswerResult;
}

const LAST_WAVE = WAVES.length - 1;
const BANNER_MS = 1500;

function BattleGame({ title, data, difficulty }: BattleGameProps) {
  const settings = DIFFICULTY[difficulty];
  const [phase, setPhase] = useState<Phase>("start");
  const [bridge, setBridge] = useState<ArenaBridge | null>(null);
  const [hp, setHp] = useState(MAX_HP);
  const [wave, setWave] = useState(0);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [missed, setMissed] = useState<GameQuestion[]>([]);
  const [fight, setFight] = useState<Fight | null>(null);
  const [banner, setBanner] = useState<{ text: string; id: number } | null>(
    null,
  );
  const [artLoaded, setArtLoaded] = useState(true);

  // The arena's events arrive outside React's render, so they read these.
  const deck = useRef<QuestionDeck | null>(null);
  const waveRef = useRef(0);
  const hpRef = useRef(MAX_HP);
  const streakRef = useRef(0);
  const nextMonsterId = useRef(0);
  const nextBannerId = useRef(0);
  const nextChestId = useRef(0);
  // Chests earned by the last answer, dropped when the student closes it.
  const pendingChests = useRef<ChestReward[]>([]);

  const showBanner = useCallback((text: string) => {
    const id = nextBannerId.current++;
    setBanner({ text, id });
    setTimeout(() => setBanner((b) => (b?.id === id ? null : b)), BANNER_MS);
  }, []);

  function startGame() {
    deck.current = new QuestionDeck(data.questions);
    waveRef.current = 0;
    hpRef.current = MAX_HP;
    streakRef.current = 0;
    pendingChests.current = [];
    setHp(MAX_HP);
    setWave(0);
    setStreak(0);
    setBestStreak(0);
    setCorrectCount(0);
    setAnsweredCount(0);
    setMissed([]);
    setFight(null);
    setBridge(new ArenaBridge()); // a fresh arena every game
    setPhase("playing");
  }

  // Listen to the arena.
  useEffect(() => {
    if (!bridge) return;
    const spawn = (waveIndex: number) => {
      const monsters: MonsterSpec[] = WAVES[waveIndex].map((kind) => ({
        id: nextMonsterId.current++,
        kind,
        hp: MONSTERS[kind].hp,
        speed: MONSTERS[kind].speed * settings.speedMultiplier,
      }));
      bridge.send({ type: "spawnWave", monsters });
    };

    return bridge.onEvent((event: ArenaEvent) => {
      if (event.type === "ready") {
        setArtLoaded(event.artLoaded);
        showBanner(`Wave 1 of ${WAVES.length}`);
        spawn(0);
      } else if (event.type === "engage") {
        setFight({
          kind: event.kind,
          question: deck.current!.next(),
          startedAt: performance.now(),
        });
      } else if (event.type === "chestOpened") {
        if (event.reward === "heal") {
          hpRef.current = Math.min(MAX_HP, hpRef.current + HEAL_AMOUNT);
          setHp(hpRef.current);
          bridge.send({ type: "heal" });
          showBanner(`Chest: +${HEAL_AMOUNT} HP!`);
        } else {
          bridge.send({ type: "freeze", ms: FREEZE_MS });
          showBanner("Chest: monsters frozen!");
        }
      } else if (event.type === "waveCleared") {
        if (waveRef.current === LAST_WAVE) {
          bridge.send({ type: "gameOver", won: true });
          showBanner("Victory!");
          setTimeout(() => setPhase("won"), 1200);
          return;
        }
        const next = waveRef.current + 1;
        waveRef.current = next;
        setWave(next);
        showBanner(
          next === LAST_WAVE
            ? "Boss wave!"
            : `Wave ${next + 1} of ${WAVES.length}`,
        );
        setTimeout(() => spawn(next), BANNER_MS);
      }
    });
  }, [bridge, settings.speedMultiplier, showBanner]);

  const answer = useCallback(
    (correct: boolean) => {
      if (!bridge || !fight || fight.result) return;
      const critical =
        correct && performance.now() - fight.startedAt < CRITICAL_MS;
      setFight({ ...fight, result: { correct, critical } });
      bridge.send({ type: "resolve", correct, critical });
      setAnsweredCount((n) => n + 1);

      if (correct) {
        setCorrectCount((n) => n + 1);
        const newStreak = streakRef.current + 1;
        streakRef.current = newStreak;
        setStreak(newStreak);
        setBestStreak((best) => Math.max(best, newStreak));
        if (newStreak % HEAL_EVERY === 0) pendingChests.current.push("heal");
        if (newStreak % FREEZE_EVERY === 0)
          pendingChests.current.push("freeze");
      } else {
        streakRef.current = 0;
        setStreak(0);
        deck.current?.retryLater(fight.question);
        setMissed((list) =>
          list.includes(fight.question) ? list : [...list, fight.question],
        );
        const damage = MONSTERS[fight.kind].damage + settings.extraDamage;
        hpRef.current = Math.max(0, hpRef.current - damage);
        setHp(hpRef.current);
      }
    },
    [bridge, fight, settings.extraDamage],
  );

  const closeFight = useCallback(() => {
    if (!bridge || !fight?.result) return;
    setFight(null);
    bridge.send({ type: "release" });
    if (hpRef.current <= 0) {
      bridge.send({ type: "gameOver", won: false });
      setTimeout(() => setPhase("lost"), 1000);
      return;
    }
    const chests = pendingChests.current;
    pendingChests.current = [];
    for (const reward of chests) {
      bridge.send({ type: "dropChest", id: nextChestId.current++, reward });
    }
    if (chests.length > 0) {
      showBanner(
        chests.includes("freeze")
          ? `${streakRef.current} in a row! Grab the blue chest to freeze them!`
          : `${streakRef.current} in a row! Grab the chest for +${HEAL_AMOUNT} HP!`,
      );
    }
  }, [bridge, fight, showBanner]);

  if (phase === "start") {
    return (
      <div className="battle battle-card">
        <h1 className="battle-title">{title}</h1>
        <p className="battle-subtitle">Monster Battle · {difficulty}</p>
        <ul className="battle-how">
          <li>
            Move with the arrow keys or WASD, or tap where you want to walk.
          </li>
          <li>When a monster reaches you, answer its question to strike it.</li>
          <li>
            Wrong answers cost HP. Survive {WAVES.length} waves and beat the
            boss!
          </li>
          <li>
            {HEAL_EVERY} right in a row drops a chest that heals you;{" "}
            {FREEZE_EVERY} in a row drops a blue chest that freezes the
            monsters. Walk to a chest to open it before it vanishes! Fast
            answers are critical hits.
          </li>
        </ul>
        <button
          type="button"
          className="battle-start"
          onClick={startGame}
          autoFocus
        >
          Start
        </button>
        <p className="battle-credit">{THEME.credit}</p>
      </div>
    );
  }

  if (phase === "won" || phase === "lost") {
    const won = phase === "won";
    return (
      <div className="battle battle-card">
        <h1 className="battle-title">{won ? "Victory!" : "Defeated..."}</h1>
        <p className="battle-subtitle">
          {won
            ? "You beat every wave and the boss!"
            : `The monsters got you on wave ${wave + 1}. Try again!`}
        </p>
        <p className="battle-stats">
          {correctCount} of {answeredCount} answers right · best streak{" "}
          {bestStreak}
        </p>
        {missed.length > 0 && (
          <section className="battle-review">
            <h2>Questions to review</h2>
            <ol>
              {missed.map((q) => (
                <li key={q.question}>
                  <p className="battle-review-question">{q.question}</p>
                  <p>
                    Answer: <strong>{q.answer}</strong>
                  </p>
                  {q.source && (
                    <p className="battle-review-source">“{q.source}”</p>
                  )}
                </li>
              ))}
            </ol>
          </section>
        )}
        <button
          type="button"
          className="battle-start"
          onClick={startGame}
          autoFocus
        >
          Play again
        </button>
        <p className="battle-credit">{THEME.credit}</p>
      </div>
    );
  }

  return (
    <div className="battle">
      <div className="battle-hud">
        <div className="battle-hp">
          <span className="battle-hud-label" id="battle-hp-label">
            HP
          </span>
          <div
            className="battle-hp-bar"
            role="progressbar"
            aria-labelledby="battle-hp-label"
            aria-valuemin={0}
            aria-valuemax={MAX_HP}
            aria-valuenow={hp}
          >
            <div
              className={`battle-hp-fill ${hp <= MAX_HP * 0.3 ? "is-low" : ""}`}
              style={{ width: `${(hp / MAX_HP) * 100}%` }}
            />
          </div>
          <span className="battle-hp-number">
            {hp}/{MAX_HP}
          </span>
        </div>
        <span className="battle-wave">
          Wave {wave + 1}/{WAVES.length}
        </span>
        <span className="battle-streak" aria-label={`Streak: ${streak}`}>
          🔥 {streak}
        </span>
      </div>

      <div className="battle-stage">
        {bridge && <Arena bridge={bridge} pace={settings.pace} />}
        {banner && (
          <p key={banner.id} className="battle-banner" role="status">
            {banner.text}
          </p>
        )}
        {fight && (
          <QuestionPanel
            question={fight.question}
            monsterName={MONSTERS[fight.kind].name}
            result={fight.result}
            continueLabel={hp > 0 ? "Keep fighting" : "See results"}
            onAnswer={answer}
            onContinue={closeFight}
          />
        )}
      </div>

      {!artLoaded && (
        <p className="battle-art-note">
          Game art isn't installed, so simple shapes are shown. See
          frontend/public/assets/README.md.
        </p>
      )}
    </div>
  );
}

export default BattleGame;
