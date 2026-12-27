"""Model command and API runners used by collection and enrichment."""
# Why each rule exists: docs/AUTOMATION_DECISIONS.md
import json
import os
import pathlib
import re
import shutil
import subprocess
import tempfile
import urllib.error
import urllib.request
from services.ai.automation.collect.site_catalogue import parse_json

GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent"

MUSE_URL = "https://api.meta.ai/v1/responses"

# Unattended AGY cannot approve a command: it is denied and prints nothing, yet exits 0.
# Allowing commands instead would let a hostile web page run them.
NO_COMMANDS = ("Use only your web search and page reading tools. Never run terminal commands, scripts or code; "
               "if a page will not open, skip it.\n\n")

class Client:
    def __init__(self, gkey, mkey, skey, budget):
        self.gkey, self.mkey, self.skey, self.budget = gkey, mkey, skey, budget
        self.cost, self.failures, self.stopped, self.agy_calls, self.unanswered = 0.0, [], False, 0, 0

    def scrub(self, msg):
        s = str(msg)
        for k in (self.gkey, self.mkey, self.skey):
            if k:
                s = s.replace(k, "***")
        return s

    def over_budget(self):
        if self.cost >= self.budget:
            self.stopped = True
            return True
        return False

    def _post(self, url, body, headers, timeout=90):
        req = urllib.request.Request(url, json.dumps(body).encode(), headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return json.loads(r.read().decode("utf-8", "replace"))
        except urllib.error.HTTPError as e:
            raise RuntimeError(self.scrub(f"HTTP {e.code}: {e.read().decode('utf-8', 'replace')[:200]}")) from None
        except Exception as e:
            raise RuntimeError(self.scrub(e)) from None

    def gemini(self, parts, tools=None):
        if self.over_budget():
            raise RuntimeError("budget reached")
        body = {"contents": [{"parts": parts}]}
        if tools:
            body["tools"] = tools
        d = self._post(GEMINI_URL, body, {"Content-Type": "application/json", "x-goog-api-key": self.gkey})
        u = d.get("usageMetadata", {})
        self.cost += (u.get("promptTokenCount", 0) + u.get("toolUsePromptTokenCount", 0)) * 0.25 / 1e6 + (u.get("candidatesTokenCount", 0) + u.get("thoughtsTokenCount", 0)) * 1.50 / 1e6
        cand = (d.get("candidates") or [{}])[0]
        text = "\n".join(p["text"] for p in (cand.get("content") or {}).get("parts", []) if "text" in p)
        ok = {m.get("retrievedUrl") for m in (cand.get("urlContextMetadata") or {}).get("urlMetadata") or [] if m.get("urlRetrievalStatus") == "URL_RETRIEVAL_STATUS_SUCCESS"}
        return text, ok

    def gemini_json(self, parts, tools=None):
        text, ok = self.gemini(parts, tools)
        try:
            return parse_json(text), ok
        except Exception:
            t2, o2 = self.gemini(parts + [{"text": "\nReturn ONLY strict valid JSON. No markdown."}], tools)
            return parse_json(t2), ok | o2

    def muse(self, parts):
        if self.over_budget():
            raise RuntimeError("budget reached")
        body = {"model": "muse-ember-1.1", "input": [{"role": "user", "content": parts}], "reasoning": {"effort": "low"}, "max_output_tokens": 6000}
        d = self._post(MUSE_URL, body, {"Content-Type": "application/json", "Authorization": f"Bearer {self.mkey}"})
        u = d.get("usage") or {}
        self.cost += u.get("input_tokens", 0) * 0.07 / 1e6 + u.get("output_tokens", 0) * 0.35 / 1e6
        return "\n".join(c["text"] for o in d.get("output") or [] for c in o.get("content") or [] if isinstance(c, dict) and c.get("text"))

    def muse_json(self, parts):
        txt = self.muse(parts)
        try:
            return parse_json(txt)
        except Exception:
            return parse_json(self.muse(parts + [{"type": "input_text", "text": "\nReturn ONLY strict valid JSON. No markdown."}]))

    def agy_json(self, prompt):
        """Web-searching agent: AGY first, Codex when AGY fails or is too slow."""
        cwd = tempfile.mkdtemp()
        answer = os.path.join(cwd, "answer.txt")
        runners = (
            ("agy", ["agy", "--sandbox", "--model", "gemini-helium-medium", "--print-timeout", "5m", "-p", NO_COMMANDS + prompt]),
            ("codex", ["codex", "--search", "exec", "--skip-git-repo-check", "-s", "read-only", "-m", "gpt-6-luna", "-c", "model_reasoning_effort=low", "-o", answer, prompt]),
            ("kiro", kiro(prompt, None)),
        )
        answered = False
        try:
            for name, cmd in runners:
                if name == "agy":
                    self.agy_calls += 1
                try:
                    r = subprocess.run(cmd, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=330, cwd=cwd)
                    if r.returncode != 0:
                        raise RuntimeError((r.stderr or r.stdout or f"exit {r.returncode}")[-300:])
                    out = pathlib.Path(answer).read_text(encoding="utf-8") if name == "codex" else ANSI.sub("", r.stdout)
                    rows = parse_json(out, want_array=True)
                    answered = True
                    if rows:
                        return rows
                    raise RuntimeError("empty list")
                except Exception as e:
                    self.failures.append({"step": "search_" + name, "error": self.scrub(e)[:300]})
            # An empty list is an answer; only no answer at all counts as a failed search.
            self.unanswered += not answered
            return []
        finally:
            shutil.rmtree(cwd, ignore_errors=True)

ANSI = re.compile(r"\x1b\[[0-9;?]*[a-zA-Z]")

# Command-line models wrap JSON in prose, so take the first value that decodes.
def parse(text):
    dec = json.JSONDecoder()
    for i, ch in enumerate(text):
        if ch in "[{":
            try:
                return dec.raw_decode(text, i)[0]
            except json.JSONDecodeError:
                pass
    raise ValueError("no JSON object in response")

def run(cmd, prompt, answer=None):
    with tempfile.TemporaryDirectory() as cwd:
        out = pathlib.Path(cwd) / "answer.txt"
        try:
            p = subprocess.run(cmd(prompt, out), input=None, stdin=subprocess.DEVNULL,
                               stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                               cwd=cwd, timeout=360, check=True)
            # Kiro colours its output, and the colour codes contain brackets that look like JSON.
            return parse(out.read_text() if answer and out.exists() else ANSI.sub("", p.stdout))
        except Exception as e:
            raise RuntimeError(f"{cmd.__name__}: {e}") from e

def agy(prompt, out):
    return ["agy", "--sandbox", "--model", "gemini-helium-medium", "--print-timeout", "9m", "-p", NO_COMMANDS + prompt]

def codex(prompt, out):
    return ["codex", "--search", "exec", "--skip-git-repo-check", "-s", "read-only", "-m", "gpt-6-luna", "-c", "model_reasoning_effort=low", "-o", str(out), prompt]

# Only the two web tools are trusted: unattended Kiro then refuses commands and files outside its folder.
def kiro(prompt, out):
    return ["kiro-cli", "chat", "--no-interactive", "--trust-tools=web_search,web_fetch", "--model", "claude-haiku-4.5", NO_COMMANDS + prompt]

# Callers pass two model families, and Kiro is the last resort, so one outage or usage limit does not stop a run.
def invoke(primary, fallback, prompt, failures):
    for runner in (primary, fallback, kiro):
        try:
            return run(runner, prompt, runner is codex), runner.__name__
        except Exception as e:
            failures.append(str(e))
    raise RuntimeError("all runners failed")
