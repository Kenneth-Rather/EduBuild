# Game art (not in git)

Monster Battle uses the free **Mystic Woods** pixel-art pack by Game Endeavor:
https://game-endeavor.itch.io/mystic-woods

Its licence lets us use and edit it in non-commercial projects, but **not
redistribute** it, so the files are git-ignored. Each teammate installs them:

1. On the itch.io page, click **Download Now** → "No thanks, just take me to the
   downloads" → download `mystic_woods_free_2.2.zip`.
2. Unzip it into this folder, then **rename** the unzipped
   `mystic_woods_free_2.2` folder to `mystic-woods`, so this file exists:
   `frontend/public/assets/mystic-woods/sprites/characters/player.png`
   (The zip and any `mystic_woods_*` folders are git-ignored too.)
3. Reload the game page.

**Paid pack (recommended).** The paid version ($3.99+, same page) adds the
lake, berry trees, logs, barrels, a gravestone and more to the arena. Unzip
`mystic_woods_2.2.zip` the same way, so its files replace the free ones in
`mystic-woods/` (same file names). The game detects which pack you have: with
the free one, those extra pieces are simply left out.

Either way all monsters are recoloured slimes for now. The paid pack also has a
skeleton, which can be added in `themePack.ts`.

Without the files the game still works; it draws simple shapes instead.
Sprite-sheet layout (frame sizes, animation rows) lives in
`frontend/src/templates/battle/themePack.ts`.

If EduBuild ever becomes commercial, the paid licence ($3.99+) is required.
