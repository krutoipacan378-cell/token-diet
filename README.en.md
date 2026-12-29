# Token Diet

[Русский](README.md)

A Claude Code plugin that finds where your tokens leak and fixes only the leaks that show up in the numbers. Everything runs on your machine: no network, telemetry, MCP or dependencies.

## Install

You need Claude Code and Node.js 20 or newer. In a Claude Code chat:

```
/plugin marketplace add krutoipacan378-cell/token-diet
/plugin install token-diet@token-diet
```

## Commands

They only run when you type them.

| Command | What it does |
|---|---|
| `/token-diet:audit` | Reads your logs and says in plain words where the tokens went and which three things to do |
| `/token-diet:split` | Splits a big prompt into stages for separate chats |
| `/token-diet:docs` | Proposes a short CLAUDE.md and a compact PROGRESS. Shows the changes first |
| `/token-diet:off` | Turns the guards off. `off on` turns them on, `off observe` goes back to observing |
| `/token-diet:bench` | Live comparison with and without the plugin. Spends tokens, shows the estimate first |

## The guard

A hint to run `/clear` when the chat has grown by 60 thousand tokens and you write "new task" or "next stage", or come back after more than an hour. At most once per chat. Only you see the hint; it never enters the model's context.

**By default the plugin only observes** and shows nothing. Turn the hint on with `/token-diet:off on`. If another plugin already gives the same hint, this one stays silent.

## Shorter version of your message

While you type, a shortened version appears above the prompt box with a "Replace" button, and you can undo it afterwards. The buttons are in Russian.

- Rules remove politeness, wordy phrases and repeated lines. This is free and calls no model. Code, paths, links and quotes stay as they are.
- Messages of 400 characters or more also get a "Shorten with Haiku" button. It uses a little of your limit and only runs when you press it. A version that lost a path, number, code or quote is rejected.

Off by default. Turn it on with `/token-diet:off on promptHint`. Needs Claude Code 2.1.287 or newer.

**It won't save much:** in the same person's logs, everything they typed adds up to 0.18% of spend.

## Real numbers

One person's logs: 9 large chats, about 4,700 model responses, $724 at API list prices. Yours will differ, so run `audit`.

| Leak | Share of spend |
|---|---:|
| Always-on weight: system, skills, agents, MCP | 20% |
| Old context after a new task starts | up to 12% |
| Cache resets after pauses and model switches | 10% |
| Screenshots | 5% |
| Test and build output | 1.2% |
| Repeated reads | 0.8% |
| Data files, lock files, build output | 0.2% |

The rows overlap, so don't add them up.

- **Estimate from old logs:** following every hint would save 3.6–4.2% of spend. Per chat it ranges from 0.3% to 19.7%, and is under 2% in half of the chats.
- **Live measurement:** not done yet.

Popular tricks such as trimming test output or blocking repeated reads are left out on purpose: on these logs each would have saved less than 1%.

## Limitations

- A hook can't fix the biggest leak, the always-on weight of plugins. The audit only tells you what to turn off.
- Dollar figures use API list prices. On a subscription they measure how much of your limit was used; they are not a bill.
- Task boundaries are guessed from wording and pauses.
- The cost of auto-compaction and background requests is not in the logs.
- Model prices are hard-coded as of 2026-12-29. The audit reports models without a known price separately.
- Reports and the hint are in Russian.

## Uninstall

```
/plugin uninstall token-diet@token-diet
/plugin marketplace remove token-diet
```

The plugin keeps its settings in its own data folder, which Claude Code deletes together with the plugin. It never edits your settings files.

## Development

`npm test`. All tests use made-up data. MIT license.
