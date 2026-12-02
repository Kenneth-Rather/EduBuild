// Integrates Phaser (open source game engine): mounts the arena in the page.

import { useEffect, useRef } from "react";
import Phaser from "phaser";
import type { ArenaBridge } from "../bridge";
import type { Pace } from "../rules";
import { THEME } from "../themePack";
import { ARENA_HEIGHT, ARENA_WIDTH, ArenaScene } from "./ArenaScene";

// The art isn't in git, so check it's installed before asking Phaser to load
// it (otherwise Phaser fills the console with errors). The dev server answers
// missing files with the web page itself, so check that an image comes back.
async function isArtInstalled(): Promise<boolean> {
  try {
    const response = await fetch(THEME.basePath + THEME.sheets.hero.url, {
      method: "HEAD",
    });
    const type = response.headers.get("content-type") ?? "";
    return response.ok && type.startsWith("image/");
  } catch {
    return false;
  }
}

function Arena({ bridge, pace }: { bridge: ArenaBridge; pace: Pace }) {
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let game: Phaser.Game | null = null;
    let cancelled = false;
    void isArtInstalled().then((artInstalled) => {
      if (cancelled) return;
      game = startGame(artInstalled);
    });
    function startGame(artInstalled: boolean) {
      return new Phaser.Game({
        type: Phaser.AUTO,
        parent: container.current!,
        width: ARENA_WIDTH,
        height: ARENA_HEIGHT,
        pixelArt: true, // keep pixel art sharp when scaled up
        backgroundColor: "#6aa84f",
        scale: {
          mode: Phaser.Scale.FIT,
          autoCenter: Phaser.Scale.CENTER_HORIZONTALLY,
        },
        audio: { noAudio: true },
        banner: false,
        scene: new ArenaScene(bridge, pace, artInstalled),
      });
    }
    return () => {
      cancelled = true;
      game?.destroy(true);
    };
  }, [bridge, pace]);

  return (
    <div
      ref={container}
      className="battle-arena"
      role="img"
      aria-label="Battle arena: move with the arrow keys or WASD, or tap where to walk"
    />
  );
}

export default Arena;
