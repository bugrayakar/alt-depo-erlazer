/*
 * Is Paneli - v0.5
 * Produces an argon2id hash for manual user creation via SQL.
 *
 * Usage:
 *   npm run hash-password            -> prompts for the password
 *   npm run hash-password -- <pass>  -> hashes the argument (beware of
 *                                       shell history when using this)
 *
 * The output includes a ready-to-edit INSERT statement for the first
 * ADMIN account, since there is no password reset in this application.
 */

"use strict";

const readline = require("readline");
const argon2 = require("argon2");

async function readPassword() {
  if (process.argv[2]) return process.argv[2];
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question("Password: ", (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

(async () => {
  const password = await readPassword();
  if (!password) {
    console.error("Empty password.");
    process.exit(1);
  }

  const hash = await argon2.hash(password, { type: argon2.argon2id });

  console.log("\nargon2id hash:\n" + hash);
  console.log("\nExample SQL for the first ADMIN (edit name/username):\n");
  console.log(
    "INSERT INTO users (name, username, password_hash, role, is_active)\n" +
    `VALUES ('Ad Soyad', 'kullaniciadi', '${hash}', 'ADMIN', 1);`
  );
})();
