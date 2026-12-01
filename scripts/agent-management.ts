import { isAbsolute } from 'node:path';
import { lstatSync, realpathSync } from 'node:fs';
import Database from 'better-sqlite3';
import { readConfig } from '../backend/infrastructure/config';
import { assertAgentStorage, setAgentSuspension } from '../backend/oidc';
import { attachIdentityFence } from '../backend/wallet-auth/identity';

let db: Database.Database | undefined;
try {
  const [operation, flag, address, ...extra] = process.argv.slice(2);
  const config = readConfig(process.env);
  const path = config.databasePath;
  if (!config.agent || !['suspend', 'restore'].includes(operation) || flag !== '--wallet' ||
      !/^0x[0-9a-fA-F]{40}$/.test(address ?? '') || extra.length ||
      !isAbsolute(path) || !lstatSync(path).isFile() || realpathSync(path) !== path) throw new Error();
  db = new Database(path, { fileMustExist: true, timeout: 5000 });
  db.pragma('foreign_keys = ON');
  attachIdentityFence(db);
  assertAgentStorage(db);
  setAgentSuspension(db, address.toLowerCase(), operation === 'suspend');
  console.log(JSON.stringify({ wallet: address.toLowerCase(), suspended: operation === 'suspend' }));
} catch {
  console.error('Use suspend|restore --wallet ADDRESS with the enabled local/test server configuration and an absolute, real DATABASE_PATH.');
  process.exitCode = 1;
} finally {
  db?.close();
}
