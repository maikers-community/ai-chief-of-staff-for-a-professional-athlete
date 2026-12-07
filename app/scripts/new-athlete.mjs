// Makes room for a new athlete: moves the current pairing, emails, account access and AI key into data/archive.
// Nothing is deleted. Stop the server first.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const data = fileURLToPath(new URL('../data/', import.meta.url));
const port = Number(process.env.PORT || 4200);
if (await fetch(`http://127.0.0.1:${port}/login`).then(() => true, () => false)) { console.error(`Stop the server on port ${port} first.`); process.exit(1); }
const files = ['state.json', 'tokens.json', 'ai.json'].filter((f) => fs.existsSync(data + f));
if (!files.length) { console.log('Already empty. Start the server and send the link it prints to the new athlete.'); process.exit(); }
const to = `${data}archive/${new Date().toISOString().replace(/[:.]/g, '-')}/`;
fs.mkdirSync(to, { recursive: true, mode: 0o700 });
for (const f of files) fs.renameSync(data + f, to + f);
console.log(`Moved ${files.join(' and ')} to ${to}\nStart the server and send the link it prints to the new athlete.\nTo go back, stop the server and move the files back.`);
