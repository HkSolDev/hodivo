"""Runs one OpenCode prompt inside sandbox-runtime (srt) and prints the answer."""
# OpenCode says its permissions are not a sandbox, so it never runs outside one here.
import json
import os
import pathlib
import subprocess
import sys
import tempfile

MODEL = "opencode/deepseek-v4.1-flash-free"  # marked safe for private text in MODEL_ROUTING.md

# Official notices live on these suffixes. Other sites stay closed: the box reads hostile web text.
SITES = ["opencode.ai", "*.opencode.ai", "models.dev", "mcp.exa.ai", "*.exa.ai",
         "*.gov.in", "*.nic.in", "*.ac.in", "*.res.in"]

# srt allows reading by default, so everything that can hold a secret is named.
HIDDEN = ["/home", "/root", "/tmp", "/var/tmp", "/mnt", "/media", "/srv", "/opt", "/data", "/var/lib", "/var/log", "/var/backups",
          "/run", "/var/run"]

# An allowed name must not lead to the router or another machine at home.
PRIVATE = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10", "fc00::/7"]

# Without a named search provider OpenCode stops to ask, and nobody can answer.
CONFIG = {"websearch": {"provider": "exa"},
          "permission": {"websearch": "allow", "webfetch": "allow", "bash": "deny", "edit": "deny"}}

def settings(home, install, box, temp):
    readable = [box, temp, install, home / ".opencode" / "bin", home / ".local" / "node24"]
    return {"network": {"allowedDomains": SITES, "deniedDomains": [], "deniedResolvedAddresses": PRIVATE},
            "filesystem": {"denyRead": HIDDEN + [str(home)], "allowRead": [str(p) for p in readable],
                           "allowWrite": [str(box), str(temp)], "denyWrite": []}}

def main(prompt):
    home = pathlib.Path.home()
    install = pathlib.Path(os.environ.get("OPENCODE_BOX") or home / ".local" / "opencode-box")
    srt = install / "node_modules" / ".bin" / "srt"
    if not srt.exists():
        sys.exit("opencode box is not installed")
    parent = home / ".cache" / "opencode-box"
    parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=parent) as root:
        # srt's website filter talks through a socket in TMPDIR, which must be readable inside.
        box, temp = pathlib.Path(root, "home"), pathlib.Path(root, "t")
        (box / ".config" / "opencode").mkdir(parents=True)
        temp.mkdir()
        (box / ".config" / "opencode" / "opencode.json").write_text(json.dumps(CONFIG))
        rules = pathlib.Path(root, "srt.json")
        rules.write_text(json.dumps(settings(home, install, box, temp)))
        path = [install / "bin", home / ".opencode" / "bin", home / ".local" / "node24" / "bin", "/usr/bin", "/bin"]
        # Built from nothing, so no API key or token of the worker reaches the model.
        env = {"HOME": str(box), "TMPDIR": str(temp), "OPENCODE_ENABLE_EXA": "1",
               "PATH": ":".join(str(p) for p in path)}
        # `timeout` still ends the box if a caller kills this script. 300s is under the callers' limits.
        return subprocess.run(["timeout", "--signal=KILL", "300", str(srt), "--settings", str(rules), "--",
                               "opencode", "run", "-m", MODEL, prompt],
                              cwd=box, env=env, stdin=subprocess.DEVNULL).returncode

if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
