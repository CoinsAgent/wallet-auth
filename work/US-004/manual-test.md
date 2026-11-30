# Test the deployed US-004 yourself

Live site: https://wallet-auth.beeswarm.dev/
CLI guidance: https://wallet-auth.beeswarm.dev/#applications
Your CLI authorizations: https://wallet-auth.beeswarm.dev/#authorizations

Current public origin: `https://wallet-auth.beeswarm.dev`. OIDC discovery: https://wallet-auth.beeswarm.dev/api/auth/.well-known/openid-configuration (issuer: `https://wallet-auth.beeswarm.dev/api/auth`). The deployed commit and database migration history have not been verified for this release. The previous domain, revision, bundle checksum and remote release path are historical and are not prerequisites for this walkthrough.

Use a test wallet and create only a disposable application. Use a separate CLI profile for this origin: `manual-wallet-auth`. A profile saved for the old domain cannot be reused with the new issuer; authorize again rather than editing or copying credentials.

## 1. Prepare the CLI on Linux

Run the CLI on the **same Linux computer as the browser** for the simplest test. Use Node.js 22.22 or newer in the Node 22 LTS line, npm, and this US-004 checkout (the CLI is not a published npm command):

```sh
cd /path/to/wallet-auth
npm ci
npm run cli -- help
```

Repository: https://github.com/CoinsAgent/wallet-auth. If checking out the repository elsewhere, use a revision containing the US-004 CLI; the server's exact release revision is not publicly confirmed. The old local `walletgate-us004-cli.tar.gz` artifact is not available in this checkout. No server build, local database initialization, `.env` or server secret is needed to run the CLI against the live service. Credentials and one-time client secrets are stored outside the repository in owner-only files by default. Do not share their contents.

Before login, check the release origin:

```sh
curl --fail --silent --show-error https://wallet-auth.beeswarm.dev/api/auth/.well-known/openid-configuration
```

Expected: JSON with the issuer above and authorization/token/UserInfo/JWKS/revocation endpoints on the same origin. Stop if the origin or issuer differs.

## 2. Sign in and approve registration

```sh
npm run cli -- login --origin https://wallet-auth.beeswarm.dev --label 'My manual test' --profile manual-wallet-auth --no-open
```

Keep the CLI running. Open the printed `authorization_url` in that computer's browser. Sign in with your wallet through the normal SIWE flow, review the wallet and installation label, check **Create new applications using single-use IATs**, then choose **Allow selected access**. Nothing is preselected. Return to the terminal; login should finish and print your wallet, authorization ID and granted permissions, without tokens.

Expected: initial login can complete with no registered applications. The browser does not need a CLI client secret, wallet private key or exported cookies.

## 3. Register a disposable application

Generate one nonsecret UUID and retain it for retries:

```sh
TEST_SUBMISSION_ID="$(node -e 'console.log(crypto.randomUUID())')"
npm run cli -- create --name 'Manual test app' --redirect https://rp.example/callback --request-id "$TEST_SUBMISSION_ID" --profile manual-wallet-auth
```

`https://rp.example/callback` is dummy registration metadata for testing CRUD, not a working RP login service. The create command obtains its IAT internally. Output should contain `application.clientId`, `replayed:false` and `secret_file`; the one-time secret itself is saved to that private local file and is not printed. Do not paste that file into chat or logs.

Copy only the public client ID into this variable:

```sh
TEST_CLIENT_ID='PASTE_application.clientId_HERE'
npm run cli -- list --profile manual-wallet-auth
```

Expected: **the list is empty at this point**. Registration permission does not automatically grant read/update/delete authority over the new client. This is intentional.

If the creation response was lost, retry the same original command with the same UUID and original authorization. It must not create another client or redisclose the secret. Do not generate a new UUID just because a response was lost. Reauthorization replaces the original parent grant, so perform any reconciliation before replacing it.

## 4. Explicitly authorize management of this client

Run login again with the same profile:

```sh
npm run cli -- login --origin https://wallet-auth.beeswarm.dev --label 'My manual test' --profile manual-wallet-auth --no-open
```

In the browser, select **Read configuration**, **Update name and redirects** and **Permanently delete** for your disposable application. You may leave registration unchecked if you do not need another client. Choose **Allow selected access**. Successful completion replaces only this profile's prior authorization.

```sh
npm run cli -- list --profile manual-wallet-auth
npm run cli -- get "$TEST_CLIENT_ID" --profile manual-wallet-auth
```

Expected: the list/detail now contains the selected app, its ID/name/redirects and no client secret. Other clients without selected read permission are absent.

## 5. Update and verify

```sh
npm run cli -- update "$TEST_CLIENT_ID" --name 'Manual test app updated' --redirect https://rp.example/updated-callback --profile manual-wallet-auth
npm run cli -- get "$TEST_CLIENT_ID" --profile manual-wallet-auth
```

Expected: the new name and complete redirect set persist. Verify atomic rejection with an invalid non-loopback HTTP redirect:

```sh
npm run cli -- update "$TEST_CLIENT_ID" --name 'Must not persist' --redirect http://rp.example/invalid --profile manual-wallet-auth
npm run cli -- get "$TEST_CLIENT_ID" --profile manual-wallet-auth
```

Expected: update exits nonzero; get still returns `Manual test app updated` and `https://rp.example/updated-callback`.

Optional: sign out of WalletGate in the browser, then run CLI `list` again. It should still work: browser session logout does not revoke the independently authorized CLI grant. Expired access tokens refresh automatically while the delegated grant is active.

## 6. Delete only the disposable client

```sh
npm run cli -- delete "$TEST_CLIENT_ID" --yes --profile manual-wallet-auth
npm run cli -- list --profile manual-wallet-auth
```

Expected: the deletion succeeds and the app is absent; its quota slot is freed. Verify a repeated deletion fails without affecting another application:

```sh
npm run cli -- delete "$TEST_CLIENT_ID" --yes --profile manual-wallet-auth
```

Expected: nonzero not-found-or-not-authorized result. Omit `--yes` in an interactive terminal if you prefer to type the selected ID as confirmation. Do not use these instructions to delete a real integration inadvertently.

## 7. Revoke this CLI authorization and clean up

Open https://wallet-auth.beeswarm.dev/#authorizations and sign in if necessary. Locate **My manual test**, confirm its authorization ID and permissions, then use **Revoke** and **Confirm revoke**.

```sh
npm run cli -- list --profile manual-wallet-auth
```

Expected: the command fails and requests new authorization. If you separately authorized another profile, verify it remains usable; otherwise this isolation check is not tested. Revocation also invalidates outstanding IATs under this authorization; it does not delete already-created clients.

```sh
npm run cli -- logout --profile manual-wallet-auth
```

Expected: server revocation is confirmed and the local profile credential is removed. If the server is unreachable, logout instead reports revocation incomplete and retains credentials for retry; use browser revocation when available. The separate one-time client-secret file is yours to remove after the disposable app is deleted.

## 8. Remote Linux/SSH alternative

If the CLI runs on a remote Linux host but your browser is local:

```sh
npm run cli -- login --origin https://wallet-auth.beeswarm.dev --label 'Remote manual test' --profile manual-wallet-auth --no-open --ssh-host YOUR_SSH_HOST
```

The event includes `ssh_forward`, an argument array containing the chosen port. On your browser's local computer, run the equivalent `ssh -N -L PORT:127.0.0.1:PORT YOUR_SSH_HOST` using that exact emitted port, then open the emitted authorization URL locally. Keep the remote CLI and tunnel running. Existing authorized SSH access is required. No Device Authorization or hosted callback relay is included. This external SSH procedure is documented but has not been retested against a real remote SSH host for the current release.

## Optional permission and wallet-isolation checks

- Authorize a second profile with read permission only. Update/delete must fail; the first profile's permissions do not carry over.
- Authorize read on app A and update on app B. You must not gain update on A or read on B.
- Sign in with a second wallet. The first wallet's clients must not appear in its consent selection, and guessed client IDs must not grant access.
- Refresh reuse has no grace. If the CLI loses a rotated refresh response, authorize again rather than manually copying/retrying old credentials.

## Latest retest — 2026-11-24 (Asia/Shanghai)

The current live origin was checked separately from local source regressions. Results and exact commands are recorded in [evidence.md](evidence.md#released-origin-retest--2026-11-24).

- Live HTTP/CLI entry checks: **33/33 passed** (HTTPS, entry assets, discovery/new issuer, public RS256 JWKS, anonymous/invalid-bearer denial, PKCE continuation binding, wallet-login requirement and local CLI cancellation). These stop before wallet sign-in and permission approval.
- Local application, management and CLI regressions: **107/107 passed across 3 test files**, using disposable local databases. They do not prove authenticated behavior of the deployed build.
- Browser inventory in this session contains no available browsers or apps. Rendered UI, physical-wallet SIWE/consent, live create/update/delete/refresh/revoke, second-wallet isolation and real SSH forwarding remain unverified for this release. Sections 2–8 are the human walkthrough, not claimed live passes.
- The previous 2026-11-16 release results remain historical evidence in `evidence.md`; they are not results for this origin. No release SHA, fresh-database claim or human acceptance is inferred from a reachable URL.
