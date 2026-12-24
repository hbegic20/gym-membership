import { readFileSync } from 'node:fs';

const [basePath, headPath] = process.argv.slice(2);

function readEntries(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8')).entries;
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}

const base = readEntries(basePath);
const head = readEntries(headPath);
const problems = [];

base.forEach((entry, index) => {
  if (JSON.stringify(head[index]) !== JSON.stringify(entry)) {
    problems.push(`Journal entry "${entry.tag}" from main was changed or removed.`);
  }
});

let previousWhen = Math.max(0, ...base.map((entry) => entry.when));
head.slice(base.length).forEach((entry, offset) => {
  if (entry.idx !== base.length + offset) {
    problems.push(
      `New migration "${entry.tag}" has idx ${entry.idx}, expected ${base.length + offset}.`,
    );
  }
  if (entry.when <= previousWhen) {
    problems.push(
      `New migration "${entry.tag}" is dated before a migration already on main, so it would be skipped. Delete it, rebase on main and generate it again.`,
    );
  }
  previousWhen = Math.max(previousWhen, entry.when);
});

if (problems.length > 0) {
  for (const problem of problems) {
    console.log(`::error::${problem}`);
  }
  process.exit(1);
}

console.log(`Migration journal OK: ${base.length} on main, ${head.length - base.length} new.`);
