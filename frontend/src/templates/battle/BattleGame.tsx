// From scratch: Monster Battle — survive 5 waves of monsters by answering questions.
// The arena (Phaser) draws and moves things; this component runs the rules.

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import type { GameQuestion, GeneratedGame } from "../../types/questions";
import Arena from "./arena/Arena";
import { ArenaBridge, type ArenaEvent, type MonsterSpec } from "./bridge";
import QuestionPanel, { type AnswerResult } from "./QuestionPanel";
import { QuestionDeck } from "./questionDeck";
import {
  type ChestReward,
  CRITICAL_MS,
  DASH_CHARGES,
  DIFFICULTY,
  FREEZE_EVERY,
  FREEZE_MS,
  HEAL_AMOUNT,
  HEAL_EVERY,
  MAX_HP,
  MONSTERS,
  questionSeconds,
  SHIELD_CHANCE,
  WAVES,
  type Difficulty,
  type FightMode,
  type MonsterKind,
} from "./rules";
import { THEME } from "./themePack";
import "./BattleGame.css";

interface BattleGameProps {
  title: string;
  data: GeneratedGame;
  difficulty: Difficulty;
  grade?: string; // younger grades get more time per question
}

type Phase = "start" | "playing" | "won" | "lost";

// An open question: a monster striking (dodge) or the hero attacking one.
interface Fight {
  kind: MonsterKind;
  mode: FightMode;
  question: GameQuestion;
  startedAt: number;
  seconds: number; // time limit for this question
  result?: AnswerResult;
}

const LAST_WAVE = WAVES.length - 1;

// Space on a focused Attack/Dash button already attacked (see the key
// handler), so it mustn't click the button as well.
const noSpaceClick = (event: ReactKeyboardEvent) => {
  if (event.key === " ") event.preventDefault();
};
const BANNER_MS = 1500;
const HINT_MS = 1800;

function BattleGame({ title, data, difficulty, grade = "" }: BattleGameProps) {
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
  const [premiumArt, setPremiumArt] = useState(true);
  // The hero's wait before attacking again, shown on the Attack button.
  const [cooldown, setCooldown] = useState<{ ms: number; id: number } | null>(
    null,
  );
  const [hint, setHint] = useState<{ text: string; id: number } | null>(null);
  const [dashes, setDashes] = useState(DASH_CHARGES);
  const [hasShield, setHasShield] = useState(false);

  // The arena's events arrive outside React's render, so they read these.
  const deck = useRef<QuestionDeck | null>(null);
  const waveRef = useRef(0);
  const hpRef = useRef(MAX_HP);
  const streakRef = useRef(0);
  const shieldRef = useRef(false);
  const nextMonsterId = useRef(0);
  const nextBannerId = useRef(0);
  const nextChestId = useRef(0);
  const nextCooldownId = useRef(0);
  // Chests earned by the last answer, dropped when the student closes it.
  const pendingChests = useRef<ChestReward[]>([]);

  const showHint = useCallback((text: string, ms = HINT_MS) => {
    const id = nextBannerId.current++;
    setHint({ text, id });
    setTimeout(() => setHint((h) => (h?.id === id ? null : h)), ms);
  }, []);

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
    shieldRef.current = false;
    pendingChests.current = [];
    setHp(MAX_HP);
    setWave(0);
    setStreak(0);
    setBestStreak(0);
    setCorrectCount(0);
    setAnsweredCount(0);
    setMissed([]);
    setFight(null);
    setCooldown(null);
    setHint(null);
    setDashes(DASH_CHARGES);
    setHasShield(false);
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
        setPremiumArt(event.premiumArt);
        showBanner(`Wave 1 of ${WAVES.length}`);
        spawn(0);
      } else if (event.type === "engage") {
        const question = deck.current!.next();
        setHint(null);
        setFight({
          kind: event.kind,
          mode: event.mode,
          question,
          startedAt: performance.now(),
          // Less time each wave; see questionSeconds in rules.ts.
          seconds: questionSeconds(question, waveRef.current, grade, difficulty),
        });
      } else if (event.type === "noTarget") {
        showHint("Walk up to a monster and face it to attack.");
      } else if (event.type === "shieldBroken") {
        shieldRef.current = false;
        setHasShield(false);
        showBanner("Your shield blocked the hit!");
      } else if (event.type === "parried") {
        showBanner("Parry! Free attack!");
      } else if (event.type === "dashes") {
        setDashes(event.charges);
      } else if (event.type === "heroCooldown") {
        const id = nextCooldownId.current++;
        setCooldown({ ms: event.ms, id });
        setTimeout(
          () => setCooldown((c) => (c?.id === id ? null : c)),
          event.ms,
        );
      } else if (event.type === "chestOpened") {
        if (event.reward === "treasure") {
          // A surprise: a shield, or HP. Never a second shield; never HP that
          // would be wasted on a full bar.
          const shield =
            !shieldRef.current &&
            (hpRef.current >= MAX_HP || Math.random() < SHIELD_CHANCE);
          if (shield) {
            shieldRef.current = true;
            setHasShield(true);
            bridge.send({ type: "shield" });
            showBanner("Chest: a shield! It blocks the next hit.");
            showHint(
              "Tip: press Space (or Attack) when a monster's ! turns gold to parry.",
              6000,
            );
          } else {
            hpRef.current = Math.min(MAX_HP, hpRef.current + HEAL_AMOUNT);
            setHp(hpRef.current);
            bridge.send({ type: "heal" });
            showBanner(`Chest: +${HEAL_AMOUNT} HP!`);
          }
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
  }, [
    bridge,
    settings.speedMultiplier,
    showBanner,
    showHint,
    grade,
    difficulty,
  ]);

  const answer = useCallback(
    (correct: boolean, timedOut = false) => {
      if (!bridge || !fight || fight.result) return;
      // Only attacks can be critical hits.
      const critical =
        correct &&
        fight.mode === "attack" &&
        performance.now() - fight.startedAt < CRITICAL_MS;
      setFight({ ...fight, result: { correct, critical, timedOut } });
      bridge.send({ type: "resolve", correct, critical });
      setAnsweredCount((n) => n + 1);

      if (correct) {
        setCorrectCount((n) => n + 1);
        const newStreak = streakRef.current + 1;
        streakRef.current = newStreak;
        setStreak(newStreak);
        setBestStreak((best) => Math.max(best, newStreak));
        if (newStreak % HEAL_EVERY === 0)
          pendingChests.current.push("treasure");
        if (newStreak % FREEZE_EVERY === 0)
          pendingChests.current.push("freeze");
      } else {
        streakRef.current = 0;
        setStreak(0);
        deck.current?.retryLater(fight.question);
        setMissed((list) =>
          list.includes(fight.question) ? list : [...list, fight.question],
        );
        // A failed dodge hurts; a missed attack only costs time.
        if (fight.mode === "dodge") {
          const damage = MONSTERS[fight.kind].damage + settings.extraDamage;
          hpRef.current = Math.max(0, hpRef.current - damage);
          setHp(hpRef.current);
        }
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
          : `${streakRef.current} in a row! Grab the chest: HP or a shield!`,
      );
    }
  }, [bridge, fight, showBanner]);

  // Space attacks and Shift dashes (not while typing, or when a focused
  // button would take the key).
  useEffect(() => {
    if (phase !== "playing" || !bridge || fight) return;
    function onKey(event: KeyboardEvent) {
      if (event.repeat) return;
      const action =
        event.key === " " ? "attack" : event.key === "Shift" ? "dash" : null;
      if (!action) return;
      const target = event.target;
      if (target instanceof Element) {
        if (target.closest("input, textarea, select")) return;
        // Other buttons (e.g. Start) keep their own Space; the Attack and
        // Dash buttons don't, so the keys work the same after clicking them.
        const button = target.closest("button");
        if (button && !button.matches(".battle-attack, .battle-dash")) return;
      }
      event.preventDefault(); // Space would scroll the page
      bridge!.send({ type: action });
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, bridge, fight]);

  if (phase === "start") {
    return (
      <div className="battle battle-card">
        <h1 className="battle-title">{title}</h1>
        <p className="battle-subtitle">Monster Battle · {difficulty}</p>
        <ul className="battle-how">
          <li>
            Move with the arrow keys or WASD, or tap where you want to walk.
          </li>
          <li>
            A monster flashes red with a <strong>!</strong> before it strikes.
            Walk away in time, or answer its question to dodge. Wrong answers
            cost HP.
          </li>
          <li>
            To attack, walk up to a monster and face it (a gold ring shows
            which one), then press <strong>Space</strong>, the{" "}
            <strong>Attack</strong> button, or tap the monster. Answer right to
            hit it. Defeat every monster to clear the wave.
          </li>
          <li>
            A shield blocks the next hit for you. Press Attack just as a
            monster&apos;s <strong>!</strong> turns gold to parry instead: you
            keep the shield and get a free attack.
          </li>
          <li>
            Press <strong>Shift</strong> or the <strong>Dash</strong> button to
            dash out of the way: monsters can't hit you mid-dash. You have{" "}
            {DASH_CHARGES} dashes, and they come back over time.
          </li>
          <li>
            Everything freezes while you answer, but watch the timer: running
            out of time counts as wrong, and the timer gets shorter each wave.
          </li>
          <li>
            Survive {WAVES.length} waves and beat the boss!
          </li>
          <li>
            {HEAL_EVERY} right in a row drops a chest with +{HEAL_AMOUNT} HP or a
            shield; {FREEZE_EVERY} in a row drops a blue chest that freezes the
            monsters. Walk to a chest to open it before it vanishes! Fast
            right answers when you attack are critical hits.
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
        {hasShield && (
          <span className="battle-shield" aria-label="Shield ready">
            🛡
          </span>
        )}
        <span
          className="battle-dashes"
          aria-label={`Dashes ready: ${dashes} of ${DASH_CHARGES}`}
        >
          💨
          {Array.from({ length: DASH_CHARGES }, (_, i) => (
            <span
              key={i}
              className={`battle-dash-pip ${i < dashes ? "is-ready" : ""}`}
            />
          ))}
        </span>
      </div>

      <div className="battle-stage">
        {bridge && <Arena bridge={bridge} windupMs={settings.windupMs} />}
        {banner && (
          <p key={banner.id} className="battle-banner" role="status">
            {banner.text}
          </p>
        )}
        {fight && (
          <QuestionPanel
            key={fight.startedAt}
            question={fight.question}
            mode={fight.mode}
            seconds={fight.seconds}
            monsterName={
              premiumArt
                ? MONSTERS[fight.kind].name
                : (MONSTERS[fight.kind].freeArtName ?? MONSTERS[fight.kind].name)
            }
            result={fight.result}
            continueLabel={hp > 0 ? "Keep fighting" : "See results"}
            onAnswer={answer}
            onContinue={closeFight}
          />
        )}
      </div>

      <div className="battle-controls">
        <button
          type="button"
          className="battle-attack"
          disabled={!!fight || !!cooldown}
          onKeyUp={noSpaceClick}
          onClick={() => bridge?.send({ type: "attack" })}
        >
          {cooldown && (
            <span
              key={cooldown.id}
              className="battle-attack-cooldown"
              style={{ animationDuration: `${cooldown.ms}ms` }}
              aria-hidden="true"
            />
          )}
          <span className="battle-attack-label">⚔ Attack</span>
          <kbd>Space</kbd>
        </button>
        <button
          type="button"
          className="battle-dash"
          disabled={!!fight || dashes === 0}
          onKeyUp={noSpaceClick}
          onClick={() => bridge?.send({ type: "dash" })}
        >
          <span>💨 Dash</span>
          <kbd>Shift</kbd>
        </button>
        <p className="battle-hint" role="status">
          {hint?.text}
        </p>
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
