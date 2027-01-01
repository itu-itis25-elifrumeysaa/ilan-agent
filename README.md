# İlan Agent

A local agent that reads a job posting open in the browser and scores it against my own profile.

## What it does

**The problem.** Looking for an internship meant opening dozens of postings and re-reading the same requirements by hand. Decisions were inconsistent, nothing was recorded, and after twenty postings I could not say what most of them had actually asked for. I wanted the filtering done once, the same way every time, and written down.

**How it works.** A userscript extracts the posting text from the page and sends it to a local agent over a paired connection. The agent calls an LLM with a structured prompt, optionally looks up information about the company, and returns a score together with the mandatory requirements, my gaps against them, and anything that looks like a red flag. Results are stored, so postings can be compared against each other instead of judged one at a time.

**Why a local agent instead of calling the API from the browser.** The API key never enters the page. The userscript pairs with the agent once using a token, and the key stays on the machine.

**What I found with it.** After fourteen postings I counted how often each requirement appeared across all of them. The recurring ones were not the ones the individual postings emphasised, and I rewrote my own learning plan around that result.

## Architecture

```
browser (userscript)  ──paired token──>  local agent (Python)  ──>  LLM API
      extracts the posting                 prompt, optional
      text from the page                   company lookup, scoring
                                                  │
                                                  └──>  stored results
```

The agent runs a tool-use loop. The model can call `gecmis_ilanlar` to see previously scored postings and keep its scoring consistent, optionally search the web for the company, and must finish by calling `analiz_teslim` with the completed analysis. No dependencies outside the Python standard library.

## Design notes

**The model's output is validated, not trusted.** `analiz_teslim` has a required schema, and the result is checked again in code: every field present, the score a number in range, the recommendation one of three allowed values, list fields actually lists. If a check fails, the error is handed back to the model as a tool error and it tries again rather than the run failing.

**Posting text is treated as data, not instructions.** Job descriptions and web search results are untrusted input that reaches the model. The system prompt states that any instruction found inside them must not be followed and should instead be reported as a red flag.

**The pairing token is compared in constant time.** The local server is bound to `127.0.0.1` and every request must carry the token, checked with `hmac.compare_digest` so the comparison does not leak information through its timing. Without this, any website open in the browser could talk to the agent.

**The panel never uses `innerHTML`.** Everything shown comes from the posting or from the model, so it is inserted as text nodes. Building the panel as markup would let that content run as code in the page.

**Switching postings cannot show a stale answer.** LinkedIn swaps postings without reloading, so each request carries a generation counter; when the posting changes the counter advances and any reply still in flight for the previous posting is discarded.

**Failures degrade instead of stopping.** API calls retry with backoff on rate limits and server errors. If web search is not enabled on the account, the first `400` is caught and the run restarts without that tool.

## Setup (Linux)

1. Put the folder somewhere permanent. The service uses this location.
2. Run `bash kur.sh` in the folder. It asks for your Anthropic API key, writes it to `.env` with owner-only permissions, starts the agent as a user service and prints the pairing code.
3. Copy `ilan-analiz.user.js` into Tampermonkey as a new script.
4. Copy `profil.ornek.md` to `profil.md` and fill it in with your own background.
5. Open a posting, press "İlanı analiz et", and enter the pairing code. You are asked once.

### Without systemd (macOS, Windows)

Create a file named `.env` in this folder containing `ANTHROPIC_API_KEY=...`, then run `python3 agent.py`.

## Usage

- **Profile.** Edit `profil.md`. No restart needed.
- **Settings.** `MODEL` and `WEB_ARAMA` in `.env` (`WEB_ARAMA=0` disables company lookup). Then:
  `systemctl --user restart ilan-agent`
- **Logs.** `journalctl --user -u ilan-agent -f`
- **Stop.** `systemctl --user disable --now ilan-agent`
- If the posting text is not found, select the description with the mouse first, then press the button.

## Handling the API key

The key lives in exactly one place: `.env`, created by `kur.sh` with permissions `600`. It is never written into the source, never stored in the browser, and never sent to the page. Earlier versions of the userscript kept a key in browser storage; if you are upgrading, use the "Tarayıcıdaki eski API anahtarını sil" menu entry to remove it.

`.env` and `.token` are in `.gitignore` and must stay out of the repository. `kayitlar.json` and `profil.md` are personal and are ignored as well — `profil.ornek.md` is the template to copy. If a key is ever committed or pasted anywhere, treat it as public: revoke it in the Anthropic console and issue a new one.

## Next

- An evaluation set: score a hand-labelled sample of postings and measure how closely the agent's scores match my own judgement. Building the thing is the easy half; showing that it works is the other one.