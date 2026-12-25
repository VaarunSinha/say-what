<p align="center">
  <img src="docs/banner.jpg" alt="Say What? Speak English. Watch what you really said. A family looks out of a cooking pot under the words: Dinner is served?!" width="100%">
</p>

# Say What?

**A voice game for English learners where your sentence comes true, exactly as you said it.**

Say "I will cook my family" and your family ends up in the pot. Add one small word and they get dinner.

_Built for [Praktika.ai](https://praktika.ai) as a fun contribution. An independent project, not affiliated with Praktika._

## Demo (59 seconds)

https://github.com/user-attachments/assets/6cd2339f-fefe-4d67-96d8-ca1284ae4801

The video shows every game, how a sentence is judged, the
[Whisper surgery](https://github.com/VaarunSinha/verbatim-whisper) and the estimated cost per 1,000 learners.

| You say "I will cook my family" | You say "I will cook **for** my family" |
|---|---|
| ![The family sits in a boiling pot. The banner says: Dinner is served?!](docs/literally-wrong.jpg) | ![The family sits at a table full of food. The banner says: Bon appétit!](docs/literally-right.jpg) |

## Two games

- **Literally.** One word changes everything: cook / cook for, bored / boring, look at / for / after, throw to / at.
- **Alibi.** The cake is gone and you are the suspect. Answer in the past simple, past continuous and past
  perfect, for a detective who takes every sentence literally.

![The detective questions the player, who said: I eat the cake last night. He answers: Right now? In my office?](docs/alibi.jpg)

Play by voice or by typing, with instructions in English, Hindi or Spanish. There is no sign-up, and progress stays in
the browser.

## The idea: the model decides, the code is funny

A language model never writes a word the player sees. It answers a few multiple-choice questions about the
sentence. Plain code turns those answers into a picture and a line that were written in advance.

```mermaid
flowchart LR
    A[Voice] --> B[Speech to text] --> C{Seen before?}
    C -- yes --> F
    C -- no --> D[Decision model<br/>picks from fixed lists]
    D --> E{Mistake?}
    E -- yes --> G[Ask again,<br/>choices reversed]
    E -- no --> F[Code picks picture,<br/>banner and line]
    G --> F
```

- **It is cheap.** Answers are short, and a sentence seen before costs nothing to judge.
- **It is safe.** The game cannot say anything nobody wrote.
- **It is fair.** Before anything is called wrong, the model is asked again with the choices reversed. If the two
  readings differ, the learner gets the benefit of the doubt.
- **Mishearing is not a mistake.** The page shows "I heard: …" first, and a retry never counts against the player.
- **It is private.** Audio and IP addresses are never stored.

## The hard part: speech to text that leaves mistakes alone

Whisper tends to fix grammar as it listens, which deletes the very mistake this game is about. I looked for a way
to stop that without training in a separate project,
[**verbatim-whisper**](https://github.com/VaarunSinha/verbatim-whisper). There, silent corrections fell from 6.0% to
3.8% on learners' sentences, with 0.9 points more wrong words. The game does not use it yet.

## Where it stands

Both games play start to finish. **The speech and grading models have not been measured with real keys or real people yet.**

| What | State |
|---|---|
| Game logic and topic files | `npm test` passes |
| Whisper small, computer voices with Indian accents | 80% of deliberate mistakes kept, 8% silently corrected, 12% misheard |
| Whisper large-v3-turbo and Nova-3 | Not tested |
| Real people's voices | Not tested |
| Grading accuracy on the 132 test sentences | Not measured |
| Cost per play and response time | Not measured |
| Real iPhone and Android | Not tested |
| Hindi and Spanish text | Written by AI, needs a native speaker |

## Run it on your machine

No keys and no cost. Speech goes to a local Whisper server, and a keyword stand-in does the grading. The stand-in is only for clicking through the game; it is not a grammar judge.

```bash
npm install
```

```bash
npm run stt:local
```

In a second terminal:

```bash
npm run dev
```

Then open http://localhost:8787. The speech server needs Python with `faster-whisper` and its `small` model already downloaded. Without it, use "Type instead".

## Use the real models

1. `npx wrangler login`
2. Copy `.dev.vars.example` to `.dev.vars` and add your keys.
3. `npm run dev:real`

Speech calls (Workers AI) count against your Cloudflare account, even from your own machine.

The grader is Jev (TypeSafe), so `TYPESAFE_API_KEY` is required: without it no sentence gets judged. Speech is Whisper large-v3-turbo; set `STT_PROVIDER` to `nova3` in `wrangler.jsonc` to try Nova-3.

## Before launch

1. **Measure the grading.** `npm run test:text` runs every sentence in `test/sentences.json` and saves accuracy, failures, response time and cost to `test/results/`. The number that matters most is correct sentences shown as wrong.
2. **Compare the speech models.** `node voice-test/run_cloudflare.mjs whisper`, then the same with `nova3`. Score each with `python3 -I voice-test/score.py voice-test/results/<name>.json`.
3. **Test with real voices.** Send friends the `/record` page (phones only allow the microphone over https, so deploy first). Unzip what they send back into `voice-test/real/`, then run `node voice-test/run_cloudflare.mjs whisper real`.
4. **Play it on a real iPhone and an Android phone.**
5. **Have native speakers read** the Hindi and Spanish.
6. **Read the cost per play** from the report below.

## Deploy

```bash
npm run deploy
```

Then set the secrets:

```bash
npx wrangler secret put TYPESAFE_API_KEY
```

```bash
npx wrangler secret put ADMIN_TOKEN
```

After the first deploy, change `og:image` in `public/index.html` to the full address (`https://your-address/og.jpg`) and deploy again, so link previews show the picture.

### Costs and limits

`wrangler.jsonc` sets a daily spending cap (`DAILY_BUDGET_USD`, 0.50) over speech and grading together, plus per-visitor limits per minute and per day. When the cap is reached, the game says so and makes no more paid calls until the next day (UTC).

Timings, tokens, audio seconds, spend and "That was right!" reports:

```bash
curl -H "authorization: Bearer YOUR_ADMIN_TOKEN" https://your-address/api/admin/report
```

## Change or add a topic

Each topic is one file in `public/topics/`: its questions for the model, its rounds, and one row per result (picture, banner, line). `test/engine.test.js` checks that every text exists in all three languages and every picture exists. Add example sentences for it to `test/sentences.json`.

## Layout

| Path | What's there |
|---|---|
| `public/` | The page, styles, topics, art |
| `public/js/engine.js` | Judging and scoring, shared by page, Worker and tests |
| `src/` | The Worker: speech, grading, limits, cache |
| `dev/` | Local speech server and stand-in grader (never deployed) |
| `test/`, `voice-test/` | Checks and measurements |
| `docs/` | Pictures for this page |
| `art/`, `scripts/build_art.py` | Source art and `npm run art`, which builds `public/art/` |

---

<sub>Independent project, not affiliated with Praktika. The character art was made with AI image generation.</sub>
