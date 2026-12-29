# AGENTS.md — open-codelab

Motore dei mini-siti dei corsi che insegnano a programmare (Marp + Markdown → sito Astro/Starlight con esempi eseguibili). È un pacchetto npm usato dai repository dei corsi, non un sito: qui non c'è contenuto didattico.

## Chi lo usa

- `~/Develop/IS/IS-Slides/site` (https://unitn-software-engineering.github.io/IS-Slides/)
- `~/Develop/ASA/DeliverooAgent.js/site` (https://unitn-asa.github.io/DeliverooAgent.js/)

Ogni corso ha solo `site/package.json`, `site/astro.config.mjs`, `site/open-codelab.config.mjs` e `site/src/content.config.ts`. Una modifica qui cambia tutti i corsi alla prossima `npm install`.

## Struttura

- `index.js` — integrazione Astro: Starlight + Svelte, generazione delle pagine prima di `astro dev` / `astro build`, header di isolamento in dev.
- `lib/config.mjs` — opzioni con i default, cartelle → lezioni.
- `lib/sync.mjs` — conversione dei deck e delle pagine, export delle slide, home page, watcher.
- `components/`, `styles/` — override di Starlight (header, timeline) e runner dei blocchi (`RunBlock`, `GitTerminal`).
- `public/coi-sw.js` — isolamento cross-origin su GitHub Pages.
- `test/run.mjs` — build del sito di un corso di prova e controlli sul risultato.

## Lavorare

```bash
npm test                               # impacchetta, installa in un corso di prova temporaneo, compila, controlla
scripts/install.sh ../../IS/IS-Slides/site   # prova le modifiche nel sito di un corso, senza toccarne i file
```

`npm install` in un sito che usa un tarball con lo stesso numero di versione **non** aggiorna il pacchetto: usare `scripts/install.sh`.

Con npm ≥ 12 `npm install` in un sito rifiuta open-codelab (`EALLOWREMOTE` o `EALLOWGIT`): aggiungere `--allow-remote=all` o `--allow-git=all`, come spiegato nel README.

- Il pacchetto si publica così com'è (sorgenti `.astro`/`.svelte` inclusi): niente build. Le opzioni sono tipizzate in `index.d.ts`: tenerlo allineato con `lib/config.mjs`.
- Non cambiare l'output per IS-Slides senza volerlo: è il riferimento (genera le pagine e confrontale con la build precedente).
- Commenti in inglese, come nel codice esistente; nessun commit o push senza richiesta esplicita.
