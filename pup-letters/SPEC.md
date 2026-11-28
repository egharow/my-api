# Pup Letters: Letter & Spelling Game for a 4-Year-Old (Paw Patrol theme)

Status: v0.3. A playable build exists (see section 15 for what's built and the review findings)

## 1. Goal
A fun, laptop-first game that helps a 4-year-old learn letter recognition, letter sounds, letter tracing, and simple spelling. It tracks progress, adapts to the child, and uses Paw Patrol characters as the guide and reward system.

Success looks like: he asks to play it, finishes a 10-minute session happily, and a parent can see which letters he knows and which need work.

## 2. Audience and design principles
- **Child:** age 4, pre-reader, short attention span (5-10 min sessions), imprecise motor control.
- **Parent:** wants to see progress, set limits, and not deal with ads or accounts.
- **Principles**
  1. **No reading required.** Everything is voice-prompted, with big icons.
  2. **No failure states.** A wrong answer gets a gentle "try again" and a hint, never a buzzer or lost points.
  3. **Instant feedback.** Every touch makes a sound or animation.
  4. **Big targets.** Buttons at least 96px; forgiving tracing tolerance.
  5. **Short loops.** Each activity is 1-2 minutes, then a reward.
  6. **Safe.** No ads, no external links, no purchases, no data leaving the device. A parent gate (a simple math question) protects settings.
  7. **Laptop-friendly for small hands.** Clicking and dragging on a trackpad is hard at 4, so tracing works by just moving the pointer ("easy tracing"). Moving targets pause on hover. The cursor is big and bright. There's a full-screen button.
  8. **Never stuck.** If he does nothing for 15 seconds, the instruction is repeated (up to 3 times).

## 3. Platform and tech (proposed)
- **Web app (PWA)** for a **laptop** (Chrome/Edge/Safari), works offline. Input: trackpad/mouse and keyboard, and touchscreen if the laptop has one. Tablet support is a later bonus.
- Plain HTML/CSS/JS with Canvas for tracing. No framework is needed. Phaser is optional later.
- Audio via Web Audio / HTMLAudio. **Voice: high-quality neural text-to-speech, not the browser's default robotic voice.** All prompts (letter names, sounds, words, praise, his name) are generated at build time with a neural TTS service (warm, friendly child-directed voice), saved as static audio files, and shipped with the app. This keeps the voice consistent and offline, with no API key needed at runtime. Browser Speech Synthesis is only a fallback for parent-added custom words.
  - **Current (interim):** browser speech synthesis. The app picks the best installed voice automatically, preferring Edge "Natural" voices, then Chrome "Google US English", then macOS "Samantha". Open the app in **Microsoft Edge** for the nicest free voice today. The `Voice.files` hook in `js/voice.js` lets recorded files replace any line without code changes.
- Progress stored in `localStorage` or IndexedDB, with multiple child profiles. Optional parent export (JSON).
- Laptop-first layout (landscape, large UI, big cursor-friendly targets). Tracing works with trackpad, mouse, or touchscreen.

## 4. Paw Patrol integration
**Structure:** a "Lookout Tower" home screen. Each pup runs a mission area (activity type). Finishing activities earns badges and unlocks pups and vehicles.

| Pup | Role in game | Activity |
|---|---|---|
| Chase | Guide and host, says the prompts | Hub, letter intro |
| Marshall | Fire truck | Trace the letter (water hose "paints" the stroke) |
| Skye | Helicopter | Letter pop (fly and tap the right letter balloons) |
| Rubble | Digger | Starts with… (dig up the picture that starts with the letter) |
| Rocky | Recycling truck | Memory match (letter to picture, then uppercase to lowercase) |
| Zuma | Hovercraft | Spelling boat (drag letters to spell a word) |
| Everest | Snow | Find the key (keyboard explorer). Missing-letter puzzles come later. |

**Rewards:** pup badges, a "Mission Complete" animation, a pup-treat counter, and a sticker book that fills over time. Unlockable pup costumes and vehicles come after milestones.

**IP note (important):** Paw Patrol characters, names, art, and voices are trademarked/copyrighted by Spin Master and Nickelodeon. This is fine for a private family project, but we should not copy official art or audio. Plan: build with **original placeholder pup-style characters** (simple, friendly dogs with the same color roles), with swappable asset folders, so you can drop in your own drawings or fan-made art for home use. Do not publish or distribute it with official assets.

## 5. Learning content
**Stage 1 (start):** uppercase letters, in a gentle order (A, B, C, D, E... then by shape groups later), letter names, and the most common sounds.
**Stage 2:** lowercase letters, uppercase/lowercase matching, and beginning sounds ("B is for ball").
**Stage 3:** first-letter spelling of 3-letter CVC words (CAT, DOG, SUN, PUP), then name spelling (his own name is the first custom word).
**Custom words:** the parent can add words (his name, family, pets, and PAW, CHASE, SKYE, and so on).

Word list tiers are data driven (`words.json`) with a picture and audio per word.

## 6. Activities (v1)
1. **Meet the Letter.** Chase shows the letter big, says its name, its sound, and a word ("A, ah, apple"). The child taps to hear again.
2. **Trace the Letter (Marshall).**
   - Canvas shows a dotted letter with a numbered start dot and arrows for stroke order.
   - The child drags a finger along the path. A water or paint trail follows the finger.
   - Guided mode: a pup mascot "leads" along the next stroke. Free mode: faint outline only.
   - Tolerance is generous. Progress is accepted if the finger stays within a wide corridor and covers 80% or more of the path points in order.
   - Success: sparkle, letter says its name, +1 treat. If off-path, the trail pauses and a gentle nudge arrow appears.
3. **Letter Pop (Skye).** Balloons float up, Chase says "Find B!", and the child taps. 5 rounds.
4. **Letter Dig (Rubble).** Tap dirt piles to reveal letters, and find the target.
5. **Match (Rocky).** Drag uppercase to lowercase, or letter to picture of its first sound.
6. **Spell It (Zuma).** The picture shows with its audio ("cat"). Empty slots appear, with letter tiles to drag in. First hint: the correct tile glows. Letters are spoken as they land, and the whole word is read back at the end.
7. **Missing Letter (Everest).** The word shows with one blank, and the child picks from 3 letters.

## 7. Adaptive difficulty
Per-letter mastery score from 0 to 5, per skill (recognize, sound, trace, spell).
- Correct on first try: +1. Correct after a hint: +0.5. A miss does not subtract.
- The game picks the next letters from: 60% letters in progress, 25% new, 15% mastered (review).
- A letter is "mastered" at 4 or more, with at least 3 correct on different days (spaced repetition).
- Session length cap is parent-configurable (default 15 min), with a gentle "pups need a nap" wind-down screen.

## 8. Progress tracking
**Child view:** sticker book, badge shelf, and a letter map (A-Z as pup-paw icons that fill with stars).

**Parent dashboard** (behind the parent gate):
- Letters known or not, per skill (recognize / sound / trace / spell)
- Time played per day and streak
- Recent sessions with accuracy
- Problem letters (frequent confusions, such as b/d)
- Settings: session limit, sound/voice, custom words, difficulty reset, child profiles, export or delete data

Event data model (stored locally):
`{ childId, ts, activity, letter|word, result: first_try|hint|skipped, durationMs }`

## 9. UX flow
Splash, then profile pick (child avatar), then Lookout Tower hub. From the hub, tap a pup to start that mission, or tap "Play" for Chase's auto-mix of activities. After each activity comes a rewards screen, then the next. Home button (a paw) is always visible top-left, and the parent gate is top-right.

## 10. Accessibility and audio
- High contrast, no time pressure, no flashing at risk-of-seizure rates
- Music and sound effects toggles, volume control
- Left-handed friendly (no gestures that need a specific side)
- Touch-only gestures: tap and drag. No pinch, no long press (except the parent gate).

## 11. Assets needed
- Pup characters (placeholder originals) and vehicles, poses: idle, cheer, hint
- A-Z letter stroke paths (SVG paths with ordered strokes for tracing; both cases)
- 100+ word pictures and audio, letter name/sound audio
- Music loop, sound effects (sparkle, pop, splash, bark-cheer)

## 11b. More in the app (v0.2 additions)
**Personalization**
- **My Name Mission:** first-run setup asks for his name. His name is spoken by the TTS voice and becomes a spelling and tracing activity from day one. He already knows these letters, so they unlock first and give early wins.
- Pick a favorite pup as his buddy (shown on every screen), plus a simple avatar.
- Daily Mission: 3 short tasks per day ("Chase needs you!") with a bonus badge for completing them, plus a streak.

**Laptop-specific**
- **Keyboard Explorer:** he presses a key and the letter appears big, with name and sound. Then "Find the W key!" with the on-screen keyboard highlighting. Teaches the keyboard and letters at once.
- **Type Your Name:** type his name with a highlighted-key hint.

**More games**
- **Alphabet Song Parade:** karaoke-style song, the pups parade with each letter lighting up.
- **Sound Safari / Rescue Mission:** a pup says a sound ("buh"), he rescues the picture that starts with it.
- **Rhyme Time:** pick the picture that rhymes (cat / hat).
- **Syllable Clap:** clap along (spacebar or click) to the beats in a word.
- **Memory Match:** flip pup cards to match uppercase/lowercase or letter/picture.
- **Letter Painting:** trace the letter with paint, then free-draw with stickers and pup stamps. Save to a gallery.
- **Sticker Book & Pup Pad:** collect pups and vehicles, dress them in costumes.
- **First Sight Words:** a small set (I, a, the, my, and, can) via spotting and spelling.
- **Numbers 1-10 (bonus pack):** trace and count objects, same engine as letters.
- **Bedtime Story Mode (calm):** short read-aloud pup story, tapping highlighted letters or words.

**Parent extras**
- Record your own voice for custom words (optional, overrides TTS).
- Weekly progress summary (printable) and a "practice this letter next" suggestion.
- Offline backup/export of progress.

## 12. Milestones
1. **M1 (core loop):** name setup, hub, Meet the Letter, Trace (uppercase), neural-TTS audio pipeline, local progress, rewards
2. **M2:** Letter Pop, Dig, Match, lowercase, mastery engine
3. **M3:** Spelling (Zuma, Everest), Keyboard Explorer, Type Your Name, word lists, custom words
3b. **M3b:** Song Parade, Sound Safari, Rhyme, Syllable Clap, Memory Match, Letter Painting, Daily Mission
4. **M4:** Parent dashboard, multi-profile, PWA offline, polish and playtest with him

## 13. Out of scope for v1
Accounts/cloud sync, online play, handwriting recognition by ML (v1 uses path-following), cursive, and languages other than English.

## 14. Decisions and open questions
**Decided**
- Device: laptop. Name letters are known, so start there. Voice: nice neural TTS. Art: placeholder original pups for now. Build in a new repo.

**Open**
1. His name (to build the first lessons and generate the audio).
2. TTS provider for the pre-generated voice (ElevenLabs, Azure Neural, or Google Cloud), and who supplies the API key. One-time generation, low cost.
3. Which of the new games/features in 11b do you want in v1 versus later?
4. New repo name (suggest `pup-letters`). The `create_repository` tool is outside this session's allowed scope, so you'll need to create the empty repo and I'll attach it.

## 15. Build status and review (v0.3)

### Built
| Area | Status |
|---|---|
| Setup with name and pronunciation ("Lavi" / "Lah-vee") | Done |
| Hub: Play mission, 7 pup activities, A-Z star map, badge shelf, streak, treats, full screen | Done |
| Meet the Letter (Chase) | Done |
| Trace: all 26 uppercase **and lowercase** letters, guide lines, numbered start dots, a "Show me" fire-truck demo, easy tracing | Done |
| "✏️ Lavi" name tracing: L, then little a, v, i | Done |
| Letter Pop (Skye): slow balloons that pause on hover, glow hint after 2 misses | Done |
| Starts with… (Rubble): 3 pictures, hover to hear each word | Done |
| Memory Match (Rocky): letter↔picture, switching to big↔little once the letter is known | Done |
| Spell It (Zuma): his name first, then CVC words and the parent's custom words. Faint "ghost" letters to copy for the first 2 tries of each word. Click or type. | Done |
| Find the Key (Everest) | Done |
| Adaptive picking and letter unlocks (his name's letters first) | Done |
| Rewards: treats, a sticker reveal after each mission, a sticker book, 8 badges | Done |
| Daily time limit with a "pups need a nap" screen and a 10-minute parent override | Done |
| Grown-ups dashboard: per-letter skills, minutes per day for the last 7 days, practice suggestions, settings, backup and restore, reset | Done |
| Recorded/neural voice files | **TODO** (reminder set) |
| Original pup artwork (emoji placeholders now) | TODO |
| Alphabet song, Rhyme Time, Syllable Clap, missing-letter puzzles, sight words, numbers, story mode | Later |
| Offline install (PWA manifest + service worker) | Later. It already works offline when opened from disk. |

### Review findings fixed in v0.3
1. **Crash:** opening Grown-ups threw an error (a helper was used before it was defined).
2. **Screen hijack:** leaving an activity during its celebration let a pending timer jump back into the game. Navigation now invalidates stale timers.
3. **Voice overlap:** queued speech kept talking after leaving a screen. It can now be cancelled. Also fixed the Chrome issues of dropped utterances and missing end events.
4. **Double logging:** spelling recorded each word twice and inflated activity counts.
5. **Upgrade safety:** saved data from an older version is now merged with new defaults instead of producing errors (NaN).
6. **Trackpad usability:** drag-to-trace was too hard for a 4-year-old, so "easy tracing" is now on by default. Balloons were too fast to click, so they're slower and pause on hover.
7. **"X is for fox"** taught the wrong sound. It's now "X is for x-ray".
8. **Learning gaps:** lowercase letters, beginning sounds and stroke-direction demos were in the spec but not built. All three are built now.
9. **Spec items not built:** the time limit, streak, custom words and progress export are built now.

### Next recommended steps (in order)
1. Playtest with Lavi for 2-3 sessions. Note where he gets stuck, then tune difficulty (tracing tolerance, rounds per mission).
2. Generate the voice files (≈300 short lines) with a neural TTS service and drop them into `audio/`.
3. Replace the emoji with original pup art.
4. Add the Alphabet Song Parade (needs a sung recording, not TTS) and Rhyme Time.
5. Make it a PWA (installable app icon on the laptop) and move it to its own repo.
