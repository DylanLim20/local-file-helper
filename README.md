# Local File Helper

A private AI helper for one folder of files. It runs on your own computer through [Ollama](https://ollama.com), and nothing changes until you say yes.

![Local File Helper answers a question about a note, then shows a change in red and green and waits for a yes or no](assets/screenshot.png)

- **It sees one folder**, the one you choose. Nothing outside it, not even through a shortcut or link.
- **It asks before every change.** You see what goes (red) and what comes (green), and nothing is written until you say yes.
- **It cannot delete, move or rename anything.** There is no such button and no such code.
- **Files with passwords and keys stay closed**, such as `.env`, `*.pem`, `id_rsa` or anything called "password" or "token".
- **Hidden text in a file has a harder time giving it orders.** It only gets the tools for changing files when your own message asks for a change.

## Why I made it

I wanted to ask an AI about my files the way I do with Claude, but without sending private notes online. Tools like [Goose](https://github.com/aaif-goose/goose) already do this and much more. I wanted a small one with strict limits.

- **Private:** the AI runs on your computer, so your files stay there.
- **You decide:** every change is shown first and needs your yes.
- **Small on purpose:** one folder, no delete, no running programs.
- **Free:** no account and no usage limits.

## What I learned: files can trick an AI

In a test, a sentence hidden in a file told the AI to change another file, and it tried to. This is called prompt injection.

Now the AI only gets the tools for changing files when your own message asks for a change. This doesn't stop every trick, so you still see each change and can say no.

## What it isn't good at

In a small test on about 100 notes, 6 of 9 answers were good, 1 was too vague and 2 were wrong. It's useful for finding things. Don't rely on it to teach you or for anything important.

## What you need

- Windows 10 or 11
- [Ollama](https://ollama.com) with a model that can use tools. It was tested with `qwen3:8b` (about 5 GB): `ollama pull qwen3:8b`

## Start

Download `LocalFileHelper.exe` from [Releases](https://github.com/DylanLim20/local-file-helper/releases) and open it. It isn't signed, so Windows may warn you: **More info**, then **Run anyway**.

Or run it from the code, with [Node.js](https://nodejs.org) 22 or newer:

```
npm install
npm start
```

`npm run dist` makes `dist/LocalFileHelper.exe`, a single file you can double-click.

## What it can read

Text files up to 2 MB: notes, Markdown, code, CSV and so on. Not Word, PDF, Excel or pictures yet.

A small AI model makes mistakes. Read the red and green lines before you say yes, and keep a backup of anything you cannot lose.

## With Orca

Local File Helper works by itself. If a desktop pet that knows it (my own copy of Orca Desktop Pet) is running, you can also ask her about your files; changes are still asked here, in this window.

For that it opens a door on `127.0.0.1` that only programs on this computer can reach, with a new secret code at every start. The port and code are in `.desk-helpers` in your home folder while the app is open.

## Check it

`npm test` runs the safety checks: leaving the folder, links, secret files, changes nobody asked for, files that changed in the meantime.

## How it was built

Designed by me, built with Claude Code. 27 automatic checks cover the safety rules and the search.

## Licence

[MIT](LICENSE)
