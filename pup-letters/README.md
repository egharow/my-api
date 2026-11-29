# Pup Letters

A letter, tracing and spelling game for a 4-year-old, with a Paw Patrol theme (emoji placeholder art). The full design and build status are in `SPEC.md`.

## Run
- **Easiest:** open **`PupLetters.html`** in Microsoft Edge. It's one self-contained file, so it works even straight from the ZIP. Copy it to the Desktop for a one-click start.
- After changing the code, rebuild it with `python3 tools/build_single.py`.
- Double-click `index.html` to open it in **Microsoft Edge** (best free voice) or Chrome.
- Or, from this folder: `python3 -m http.server 8000`, then open http://localhost:8000.
- Press ⛶ for full screen. Progress is saved in this browser on this laptop. Use Grown-ups → Backup to save a copy.
- Grown-ups button: answer the math question to see progress and change settings (name, voice, speed, daily limit, extra words).
- Trackpad tip: "Easy tracing" is on, so he just moves the pointer along the letter without holding the button. Turn on tap-to-click in the laptop's trackpad settings.

## Activities
| Pup | Activity |
|---|---|
| Chase | Meet a letter |
| Marshall | Trace big and little letters (plus the ✏️ name button) |
| Skye | Letter balloon pop |
| Rubble | Starts with… |
| Rocky | Memory match |
| Zuma | Spell it (his name first) |
| Everest | Find the key |

▶ Play runs a mixed 7-step mission, then a sticker reward.

## Files
`js/store.js` progress · `js/voice.js` speech and sound effects · `js/letters.js` letter data and stroke paths · `js/games.js` activities · `js/app.js` screens.

## TODO
- **Replace the voice** (reminder set). Generate neural-TTS or recorded audio, put it in `audio/`, and map text to file in `Voice.files` (`js/voice.js`).
- Replace the emoji placeholders with original artwork.
- More games (song, rhymes, missing letter), PWA install, and move this to its own repo.
