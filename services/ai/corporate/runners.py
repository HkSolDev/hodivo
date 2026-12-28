"""Isolated command runners and per-run fallback state."""

from pathlib import Path
import os
import subprocess
import tempfile
import time

from services.ai.automation.ai_runners import NO_COMMANDS, Client, agy, agy_low, parse

TIMEOUT = 600


# These tools read text written by strangers. Tested with a secret file and no
# "no commands" wording: codex and agy could read it by default, and opencode's
# background service ignored its deny rules, so opencode stays out. agy is a
# backup only: with --sandbox, no allow rules and the empty folder run() makes,
# it was refused reads outside that folder, writes, commands and page fetches.
# It can still read what is inside the folder and search the web.
CODEX_LOCKS = ("shell_tool", "unified_exec", "plugins", "apps", "multi_agent", "computer_use", "browser_use", "in_app_browser")


def codex(prompt, out):
    locks = [arg for name in CODEX_LOCKS for arg in ("-c", f"features.{name}=false")]
    # The user's config adds tools of its own, some able to read files.
    return ["codex", "exec", "--skip-git-repo-check", "--ignore-user-config", "-s", "read-only", *locks,
            "-m", "gpt-6-luna", "-c", "model_reasoning_effort=low", "-o", str(out), NO_COMMANDS + prompt]


def kiro(prompt, out):
    # The page text is in the prompt, so it needs no tool at all.
    return ["kiro-cli", "chat", "--no-interactive", "--model", "glm-5", "--trust-tools=", NO_COMMANDS + prompt]


# A plain API call: it reads only the prompt, so no file on this machine is at risk.
_gemini = None


def use_gemini_key():
    """Take the key out of the environment, so the command line tools never inherit it."""
    global _gemini
    key = os.environ.pop("GEMINI_API_KEY", "")
    if key:
        _gemini = Client(key, "", "", float(os.environ.get("CORPORATE_GEMINI_BUDGET", "0.50")))
    return _gemini is not None


def gemini(prompt, out):
    return _gemini.gemini_json([{"text": prompt}])[0]


def family(name):
    # The AGY models used here are Gemini, like the API key: one must not check the other.
    return "gemini" if name in ("agy", "agy_low", "gemini") else name


def run(runner, prompt):
    if runner is gemini:
        return gemini(prompt, None)
    with tempfile.TemporaryDirectory() as cwd:
        out = Path(cwd) / "answer.txt"
        try:
            result = subprocess.run(runner(prompt, out), stdin=subprocess.DEVNULL, capture_output=True, text=True, cwd=cwd, timeout=TIMEOUT, check=True)
        except subprocess.CalledProcessError as err:
            raise RuntimeError(f"exit status {err.returncode}") from None
        except subprocess.TimeoutExpired:
            raise RuntimeError(f"timed out after {TIMEOUT} seconds") from None
        return parse(out.read_text(encoding="utf-8") if runner is codex and out.exists() else result.stdout)


# Search only: with these switches neither tool could read a planted secret file.
def search_codex(prompt, out):
    command = codex(prompt, out)
    command[-3:-3] = ["-c", 'web_search="live"']
    return command


def search_kiro(prompt, out):
    command = kiro(prompt, out)
    command[command.index("--trust-tools=")] = "--trust-tools=web_search,web_fetch"
    return command


def ask(chain, prompt, key):
    """First tool that answers with the list we need."""
    errors = []
    for runner in chain:
        try:
            answer = run(runner, prompt)
            if isinstance(answer, dict) and isinstance(answer.get(key), list):
                return answer, runner.__name__
            errors.append(f"{runner.__name__}: no {key} list")
        except Exception as err:
            errors.append(f"{runner.__name__}: {err}")
    raise RuntimeError("; ".join(errors))


class RunnerPool:
    def __init__(self, run_fn=run):
        self.run = run_fn
        # Ahead of the Gemini key, which costs money. The cheaper model writes.
        self.extra = (gemini,) if use_gemini_key() else ()
        self.counts = {}
        self.failures = []
        self.attempts = []

    def invoke(self, stage, prompt, writer=None):
        # Codex at low effort returned no jobs from a page listing 13, so Kiro lists first.
        writing = stage in ("list", "extract", "fix")
        chain = (kiro, codex, agy_low, *self.extra) if writing else (codex, agy, *self.extra, kiro)
        empty = None
        for runner in chain:
            name = runner.__name__
            if (writer and family(name) == family(writer)) or self.counts.get(name, 0) >= 2:
                continue
            start = time.monotonic()
            try:
                result = self.run(runner, prompt)
                required = "jobs" if stage in ("list", "extract", "fix") else "problems"
                if not isinstance(result, dict) or not isinstance(result.get(required), list):
                    raise ValueError(f"response missing {required} list")
                if required == "jobs" and ((stage != "list" and not result["jobs"]) or not all(isinstance(job, dict) for job in result["jobs"]) or (stage == "fix" and len(result["jobs"]) != 1)):
                    raise ValueError("invalid jobs list")
                self.counts[name] = 0
                self.attempts.append({"stage": stage, "tool": name, "seconds": round(time.monotonic() - start, 3), "outcome": "ok"})
                if stage == "list" and not result["jobs"]:
                    # Not a failure, but one model saying "no jobs" needs a second opinion.
                    empty = result, name
                    continue
                return result, name
            except Exception as err:
                self.counts[name] = self.counts.get(name, 0) + 1
                self.failures.append(f"{name}: {err}")
                self.attempts.append({"stage": stage, "tool": name, "seconds": round(time.monotonic() - start, 3), "outcome": "failed"})
        if empty:
            return empty
        raise RuntimeError(f"no {stage} tool available")

    def exhausted(self):
        return all(self.counts.get(r.__name__, 0) >= 2 for r in (kiro, codex, agy_low, *self.extra))
