import fs from 'node:fs';
import path from 'node:path';

const EMPTY = { ownerId: null, emails: {}, items: {}, actions: {}, cal: null, log: [], editing: null, tgOffset: 0, lastBrief: null, countdowns: [] };

// One JSON file, one process. Every save is written to a temp file first.
export function openStore(file) {
  let data = structuredClone(EMPTY);
  if (file && fs.existsSync(file)) data = { ...data, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
  return {
    data,
    save() {
      if (!file) return;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify(data, null, 1), { mode: 0o600 });
      fs.renameSync(file + '.tmp', file);
    },
  };
}
