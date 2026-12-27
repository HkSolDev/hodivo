"""Talks to the local corporate jobs API (refuses non-localhost hosts in this slice)."""

import json
import os
import urllib.error
import urllib.parse
import urllib.request

DEFAULT_API = "http://127.0.0.1:8081"
BATCH_SIZE = 100
_LOCAL_HOSTS = frozenset({"localhost", "127.0.0.1"})


def require_local_api(base_url=None):
    """Return normalized base URL if it targets localhost/127.0.0.1, else raise ValueError."""
    raw = (base_url if base_url is not None else os.environ.get("HODIVO_API") or DEFAULT_API).strip().rstrip("/")
    parsed = urllib.parse.urlsplit(raw)
    host = (parsed.hostname or "").lower()
    if (
        parsed.scheme not in ("http", "https")
        or parsed.username is not None
        or parsed.password is not None
        or host not in _LOCAL_HOSTS
    ):
        raise ValueError(f"Refusing non-local HODIVO_API in this slice: {raw}")
    return raw


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise urllib.error.HTTPError(req.full_url, code, f"refusing redirect to {newurl}", headers, fp)


def _request_json(url, token, method="GET", payload=None, timeout=30):
    headers = {"Authorization": f"Bearer {token}"}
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
