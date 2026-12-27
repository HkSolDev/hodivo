"""Talks to the corporate jobs API: this machine, or the live Hodivo API and no other host."""

import json
import os
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

DEFAULT_API = "http://127.0.0.1:8081"
BATCH_SIZE = 100
_LOCAL_HOSTS = frozenset({"localhost", "127.0.0.1"})
# The token is sent with each request, so the live address is exact and https only.
LIVE_API = "https://api.hodivo.app"


def require_local_api(base_url=None):
    """Return normalized base URL if it targets localhost/127.0.0.1, else raise ValueError."""
    raw = (base_url if base_url is not None else os.environ.get("HODIVO_API") or DEFAULT_API).strip().rstrip("/")
    if raw == LIVE_API:
        return raw
    parsed = urllib.parse.urlsplit(raw)
    host = (parsed.hostname or "").lower()
    if (
        parsed.scheme not in ("http", "https")
        or parsed.username is not None
        or parsed.password is not None
        or host not in _LOCAL_HOSTS
    ):
        raise ValueError(f"Refusing HODIVO_API: {raw}")
    return raw


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise urllib.error.HTTPError(req.full_url, code, f"refusing redirect to {newurl}", headers, fp)


def _request_json(url, token, method="GET", payload=None, timeout=30):
    # Cloudflare refuses Python's default User-Agent (error 1010), so say who we are.
    headers = {"Authorization": f"Bearer {token}", "User-Agent": "hodivo-collector/1.0"}
    data = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    opener = urllib.request.build_opener(_NoRedirectHandler())
    with opener.open(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def fetch_roles(base_url=None, token=None, timeout=30):
    """Read existing role names from the local API; return [] if unreadable."""
    api = require_local_api(base_url)
    auth = token if token is not None else os.environ.get("INGEST_TOKEN", "")
    if not auth:
        return []
    try:
        data = _request_json(f"{api}/api/internal/corporate-roles", auth, timeout=timeout)
    except (OSError, ValueError, urllib.error.URLError) as err:
        print(f"warning: could not read roles from {api}: {err}")
        return []
    roles = []
    for row in data.get("roles", []) if isinstance(data, dict) else []:
        name = row.get("name") if isinstance(row, dict) else None
        field = row.get("field") if isinstance(row, dict) else None
        role = {"name": name.strip(), "field": field} if isinstance(name, str) and name.strip() and isinstance(field, str) and field.strip() else None
        if role and role not in roles:
            roles.append(role)
    return roles


def publish_jobs(jobs, base_url=None, token=None, timeout=60):
    """POST ready jobs in batches of at most 100 and print each outcome."""
    api = require_local_api(base_url)
    auth = token if token is not None else os.environ.get("INGEST_TOKEN", "")
    if not auth:
        raise RuntimeError("INGEST_TOKEN is required to publish")
    outcomes = []
    for start in range(0, len(jobs), BATCH_SIZE):
        batch = jobs[start : start + BATCH_SIZE]
        reply = _request_json(
            f"{api}/api/internal/corporate-jobs",
            auth,
            method="POST",
            payload={"jobs": batch},
            timeout=timeout,
        )
        for item in reply.get("results", []) if isinstance(reply, dict) else []:
            if not isinstance(item, dict):
                continue
            idx = item.get("index")
            valid_index = type(idx) is int and 0 <= idx < len(batch)
            job = batch[idx] if valid_index else {}
            label = f"{(job.get('company') or {}).get('name', '?')} / {job.get('title', '?')}"
            outcome = item.get("outcome", "unknown")
            errors = f" ({', '.join(map(str, item['errors']))})" if item.get("errors") else ""
            print(f"  {outcome}: {label}{errors}")
            outcomes.append({**item, "index": start + idx if valid_index else None})
    return outcomes


def role_key(name):
    """Matches role-key.ts, so a spelling variant is seen as the same stored role."""
    return "".join(c for c in unicodedata.normalize("NFKC", name).lower() if unicodedata.category(c)[0] in "LMN" or c in "+#")


def roles_with_paths(base_url=None, token=None, timeout=60):
    """(role, field) pairs that already have a path; a failed read raises, so nothing is overwritten."""
    api = require_local_api(base_url)
    data = _request_json(f"{api}/api/internal/corporate-roles", token or os.environ["INGEST_TOKEN"], timeout=timeout)
    return {(role_key(row["name"]), row["field"]) for row in data["roles"] if row.get("stages")}


def publish_path(path, base_url=None, token=None, timeout=60):
    api = require_local_api(base_url)
    body = {key: path[key] for key in ("field", "role", "stages")}
    reply = _request_json(f"{api}/api/internal/corporate-roadmaps", token or os.environ["INGEST_TOKEN"], method="POST", payload=body, timeout=timeout)
    if reply.get("outcome") not in ("created", "updated"):
        raise RuntimeError(f"rejected: {reply.get('errors')}")
