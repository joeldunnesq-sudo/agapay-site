import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { deleteDonor } from '../src/lib/core.js';

const db = new DatabaseSync(':memory:');
for (const name of [
  '0001_production_records.sql',
  '0020_platform_identity.sql',
  '0144_guard_identity_deletes.sql',
]) {
  db.exec(readFileSync(new URL('../migrations/' + name, import.meta.url), 'utf8'));
}
const activate = readFileSync(new URL('./activate-identity-delete-guard.sql', import.meta.url), 'utf8');
const insertDonor = db.prepare("INSERT INTO donors (email, updated_at, data) VALUES (?, 'now', '{}')");
const donors = () => db.prepare('SELECT email FROM donors ORDER BY email').all().map((row) => row.email);
const count = (table) => db.prepare('SELECT count(*) AS n FROM ' + table).get().n;
insertDonor.run('old@example.com');
insertDonor.run('other@example.com');
insertDonor.run('pre-deploy@example.com');
db.exec("DELETE FROM donors WHERE email='pre-deploy@example.com'");
assert.deepEqual(donors(), ['old@example.com', 'other@example.com']);

db.exec("INSERT INTO platform_users (id,email) VALUES ('staff1','staff1@example.com'),('staff2','staff2@example.com')");
db.exec("CREATE TABLE staff_consent (id TEXT PRIMARY KEY REFERENCES platform_users(id) ON DELETE CASCADE)");
db.exec("INSERT INTO staff_consent VALUES ('staff1'), ('staff2')");
assert.throws(() => db.exec('DELETE FROM platform_users'), /can be disabled/);
assert.equal(count('staff_consent'), 2);

db.exec(activate);
db.exec(activate);
assert.throws(() => db.exec('DELETE FROM donors'), /account-scoped delete/);
assert.deepEqual(donors(), ['old@example.com', 'other@example.com']);
assert.equal(count('platform_users'), 2);

const adapter = {
  prepare(sql) {
    const statement = db.prepare(sql);
    return {
      bind(...params) {
        return { run: () => statement.run(...params) };
      },
    };
  },
  async batch(statements) {
    db.exec('BEGIN');
    try {
      const result = statements.map((statement) => statement.run());
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  },
};
const kvDeletes = [];
const env = { AGAPAY_DB: adapter, AGAPAY_REGISTRATIONS: { delete: async (key) => kvDeletes.push(key) } };
const countPermits = () => db.prepare("SELECT count(*) AS n FROM app_settings WHERE key LIKE 'donor_identity_delete_permit:%'").get().n;
await deleteDonor(env, ' Old@Example.com ');
assert.deepEqual(donors(), ['other@example.com']);
assert.equal(countPermits(), 0);
assert.equal(kvDeletes.length, 1);

// A failed batch must leave the row, permit, and KV fallback intact.
db.exec("CREATE TRIGGER force_donor_error BEFORE DELETE ON donors BEGIN SELECT RAISE(ABORT, 'simulated failure'); END");
await assert.rejects(deleteDonor(env, 'other@example.com'), /simulated failure/);
assert.equal(countPermits(), 0);
assert.equal(kvDeletes.length, 1);
assert.deepEqual(donors(), ['other@example.com']);
db.exec('DROP TRIGGER force_donor_error');

// Legitimate operations must still work when there is just one account.
await deleteDonor(env, 'other@example.com');
assert.deepEqual(donors(), []);
assert.equal(countPermits(), 0);
assert.equal(kvDeletes.length, 2);
db.exec("UPDATE platform_users SET status='disabled' WHERE id='staff1'");
assert.equal(count('platform_users'), 2);
assert.equal(count('staff_consent'), 2);
db.close();
console.log('PASS - database account-delete guards, staged activation, scoped deletion, and atomic rollback');
