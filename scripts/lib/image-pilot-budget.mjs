import { DatabaseSync } from 'node:sqlite';

// Local pilot ledger, not an assertion of Cloudflare account-wide quota headroom.
// Holds pending jobs across restarts; production can move this schema to its own D1 registry.
export class PilotBudget {
  constructor(filename, limit = 4) {
    this.db = new DatabaseSync(filename);
    this.limit = limit;
    this.db.exec(`PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS pilot_cycles (
        cycle TEXT PRIMARY KEY, allowance INTEGER NOT NULL,
        used INTEGER NOT NULL DEFAULT 0, reserved INTEGER NOT NULL DEFAULT 0,
        CHECK (used >= 0 AND reserved >= 0 AND used + reserved <= allowance)
      );
      CREATE TABLE IF NOT EXISTS pilot_jobs (
        id TEXT PRIMARY KEY, cycle TEXT, required INTEGER NOT NULL,
        state TEXT NOT NULL, payload TEXT NOT NULL, error TEXT,
        CHECK (state IN ('queued','running','complete','failed'))
      );`);
  }
  transaction(work) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const result = work(); this.db.exec('COMMIT'); return result; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  cycle(cycle) {
    this.db.prepare('INSERT OR IGNORE INTO pilot_cycles (cycle, allowance) VALUES (?, ?)').run(cycle, this.limit);
    return this.db.prepare('SELECT * FROM pilot_cycles WHERE cycle = ?').get(cycle);
  }
  reserve(id, cycle, payload, required = 2) {
    if (!Number.isInteger(required) || required < 1) throw new Error('Invalid conversion count');
    return this.transaction(() => {
      this.cycle(cycle);
      const old = this.db.prepare('SELECT * FROM pilot_jobs WHERE id = ?').get(id);
      if (old && ['running', 'complete', 'failed'].includes(old.state)) return { ...old, acquired: false };
      if (old) required = old.required;
      this.db.prepare(`INSERT INTO pilot_jobs (id, required, state, payload) VALUES (?, ?, 'queued', ?)
        ON CONFLICT(id) DO NOTHING`).run(id, required, JSON.stringify(payload));
      const update = this.db.prepare(`UPDATE pilot_cycles SET reserved = reserved + ?
        WHERE cycle = ? AND allowance - used - reserved >= ?`).run(required, cycle, required);
      if (update.changes) this.db.prepare("UPDATE pilot_jobs SET cycle = ?, state = 'running' WHERE id = ?").run(cycle, id);
      return { ...this.db.prepare('SELECT * FROM pilot_jobs WHERE id = ?').get(id), acquired: !!update.changes };
    });
  }
  finish(id, successful) {
    return this.transaction(() => {
      const job = this.db.prepare('SELECT * FROM pilot_jobs WHERE id = ?').get(id);
      if (job?.state !== 'running') throw new Error('Job has no reservation');
      // Conservatively consume the reservation even on failure: conversion may have happened.
      this.db.prepare('UPDATE pilot_cycles SET reserved = reserved - ?, used = used + ? WHERE cycle = ?')
        .run(job.required, job.required, job.cycle);
      this.db.prepare('UPDATE pilot_jobs SET state = ? WHERE id = ?').run(successful ? 'complete' : 'failed', id);
    });
  }
  pending() { return this.db.prepare("SELECT * FROM pilot_jobs WHERE state = 'queued' ORDER BY rowid").all(); }
  status(cycle) { const state = this.cycle(cycle); return { ...state, remaining: state.allowance - state.used - state.reserved, queued: this.pending().length, provider: 'local-sharp-pilot', cloudflareTransformsUsed: 0 }; }
  close() { this.db.close(); }
}
