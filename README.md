# Local File Helper

Ask about the files in one folder, in plain English. The AI runs on your own computer through [Ollama](https://ollama.com), so your files never leave it.

- **It sees one folder**, the one you choose. Nothing outside it, not even through a shortcut or link.
- **It asks before every change.** You see what goes (red) and what comes (green), and nothing is written until you say yes.
- **It cannot delete, move or rename anything.** There is no such button and no such code.
- **Files with passwords and keys stay closed**, such as `.env`, `*.pem`, `id_rsa` or anything called "password" or "token".
- **A file cannot give it orders.** It only gets the tools for changing files when your own message asks for a change.

## What you need

- Windows 10 or 11
- [Ollama](https://ollama.com) with a model that can use tools. `qwen3:8b` works well (about 5 GB): `ollama pull qwen3:8b`
- [Node.js](https://nodejs.org) 22 or newer, to run it from this folder

## Start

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

## Licence

[MIT](LICENSE)
