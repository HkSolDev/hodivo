# Old home server: collection and email

Runs on Ubuntu 22.04 x86_64 as a normal user, without sudo or Docker: the AGY and Codex logins live on
the host. AWS serves the site; this server only collects data and sends the digest.

| File          | Job                                                                                        |
| ------------- | ------------------------------------------------------------------------------------------ |
| `setup.sh`    | Installs Node 24 under `~/.local`, the dependencies and runs the tests. Safe to repeat.    |
| `digest.sh`   | Sends the digest, then copies the send record (14 kept).                                   |
| `collect.sh`  | One India rotation cycle, **publishing** what passes the checks.                           |
| `schedule.sh` | `on`, `off` or `status` for its own two crontab lines: 08:00 and 19:00, and every 6 hours. |

- Times are the server's clock, which must be IST.
- `.env` (mode 600) sits at the checkout root. Prompts: `~/hodivo-data/Prompts.md`.
- Send record: `~/hodivo-data/email-digest.sqlite`, set as `DIGEST_DB_PATH`. Logs: `~/hodivo-logs/`.
