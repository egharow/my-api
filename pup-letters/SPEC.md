# Pup Letters: Letter & Spelling Game for a 4-Year-Old (Paw Patrol theme)

Status: DRAFT v0.1, for review

## 1. Goal
A fun, tablet-friendly game that helps a 4-year-old learn letter recognition, letter sounds, letter tracing, and simple spelling. It tracks progress, adapts to the child, and uses Paw Patrol characters as the guide and reward system.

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
  6. **Safe.** No ads, no external links, no purchases, no data leaving the device. A parent gate (hold 3 seconds or a simple math question) protects settings.

## 3. Platform and tech (proposed)
- **Web app (PWA)**, installable on an iPad or Android tablet, works offline.
- Plain HTML/CSS/JS with Canvas for tracing. No framework is needed. Phaser is optional later.
- Audio via Web Audio / HTMLAudio. Voice prompts are pre-recorded files (a parent's voice is a nice option) or the browser's Speech Synthesis as a fallback.
- Progress stored in `localStorage` or IndexedDB, with multiple child profiles. Optional parent export (JSON).
- Landscape orientation, touch-first (mouse also works for desktop testing).

## 4. Paw Patrol integration
**Structure:** a "Lookout Tower" home screen. Each pup runs a mission area (activity type). Finishing activities earns badges and unlocks pups and vehicles.

| Pup | Role in game | Activity |
|---|---|---|
| Chase | Guide and host, says the prompts | Hub, letter intro |
| Marshall | Fire truck | Trace the letter (water hose "paints" the stroke) |
| Skye | Helicopter | Letter pop (fly and tap the right letter balloons) |
| Rubble | Digger | Letter dig (find the letter hidden in the dirt) |
| Rocky | Recycling truck | Sort and match (uppercase to lowercase) |
| Zuma | Hovercraft | Spelling boat (drag letters to spell a word) |
| Everest | Snow | Missing-letter puzzles (C_T) |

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

## 12. Milestones
1. **M1 (core loop):** hub, Meet the Letter, Trace (uppercase), local progress, rewards
2. **M2:** Letter Pop, Dig, Match, lowercase, mastery engine
3. **M3:** Spelling (Zuma, Everest), word lists, custom words
4. **M4:** Parent dashboard, multi-profile, PWA offline, polish and playtest with him

## 13. Out of scope for v1
Accounts/cloud sync, online play, handwriting recognition by ML (v1 uses path-following), cursive, and languages other than English.

## 14. Open questions
1. Which device does he use (iPad, Android tablet, Fire tablet, or laptop)?
2. Does he already know any letters (his name's letters)? That sets the starting point.
3. Voice: your recorded voice, or the text-to-speech voice for prompts?
4. Art: placeholder pups now, or will you supply images?
5. Should the build live in this repo (`pup-letters/`) or its own new repo? This repo currently holds an unrelated API.
