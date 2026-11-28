# Pup Letters

Letter, tracing and spelling game for a 4-year-old (Paw Patrol themed with placeholder emoji art). See `SPEC.md`.

## Run
Open `index.html` in Chrome or Edge (double-click), or from this folder: `python3 -m http.server 8000` and visit http://localhost:8000.
Progress is stored in the browser (localStorage). Parent dashboard: "Grown-ups" button (answer the math question).

## Games (v1)
Meet the Letter (Chase), Trace (Marshall), Letter Pop (Skye), Spell It (Zuma, starts with his name), Keyboard Explorer (Everest).

## TODO
- **Replace the voice.** Currently the browser's built-in speech (best installed voice, picked automatically; choose another in Grown-ups). Plan: generate neural-TTS or recorded audio files and map text to file in `Voice.files` (js/voice.js).
- Replace emoji placeholders with original/own artwork.
- Later games from SPEC.md: Memory Match, Rhyme Time, Sound Safari, Song Parade, lowercase, daily missions.
- Move into its own repo.
