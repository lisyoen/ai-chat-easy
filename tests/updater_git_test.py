#!/usr/bin/env python3
"""Git-clone update: host.py pulls even when git reports "dubious ownership" for the folder,
without the user having to change their git settings."""
import json, os, shutil, struct, subprocess, sys, tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)


def run(cwd, *args, env=None):
    return subprocess.run(["git", "-C", cwd, *args], capture_output=True, text=True, env=env)


def main():
    work = tempfile.mkdtemp()
    try:
        env = dict(os.environ, GIT_CONFIG_GLOBAL=os.path.join(work, "gitconfig"), GIT_CONFIG_NOSYSTEM="1",
                   GIT_AUTHOR_NAME="t", GIT_AUTHOR_EMAIL="t@example.com", GIT_COMMITTER_NAME="t", GIT_COMMITTER_EMAIL="t@example.com")
        origin = os.path.join(work, "origin")
        os.makedirs(os.path.join(origin, "updater"))
        shutil.copy(os.path.join(REPO, "updater", "host.py"), os.path.join(origin, "updater", "host.py"))
        subprocess.run(["git", "init", "-q", "-b", "main", origin], check=True, env=env)
        run(origin, "add", "-A", env=env); run(origin, "commit", "-qm", "one", env=env)
        clone = os.path.join(work, "clone")
        subprocess.run(["git", "clone", "-q", origin, clone], check=True, env=env)
        open(os.path.join(origin, "new.txt"), "w").write("two")
        run(origin, "add", "-A", env=env); run(origin, "commit", "-qm", "two", env=env)

        # From here git treats every folder as owned by somebody else; only the origin is trusted.
        for d in (origin, os.path.join(origin, ".git")):
            subprocess.run(["git", "config", "--global", "--add", "safe.directory", d], check=True, env=env)
        env["GIT_TEST_ASSUME_DIFFERENT_OWNER"] = "1"
        if run(clone, "rev-parse", "HEAD", env=env).returncode == 0:
            print("updater git untrusted-folder test SKIPPED (this git has no ownership check)")
            return
        msg = json.dumps({"action": "update"}).encode()
        p = subprocess.run([sys.executable, os.path.join(clone, "updater", "host.py")],
                           input=struct.pack("<I", len(msg)) + msg, capture_output=True, env=env, timeout=60)
        n = struct.unpack("<I", p.stdout[:4])[0]
        r = json.loads(p.stdout[4:4 + n])
        assert r.get("ok") and r.get("mode") == "git" and not r.get("upToDate"), r
        assert os.path.isfile(os.path.join(clone, "new.txt")), "pull did not bring the new commit"
        cfg = open(env["GIT_CONFIG_GLOBAL"]).read()
        listed = "directory = " + clone.replace("\\", "/") in cfg
        per_command = run(clone, "-c", "safe.directory=" + clone.replace("\\", "/"), "rev-parse", "HEAD", env=env).returncode == 0
        # Git 2.38+ accepts the per-command exception, so the global settings must stay untouched.
        assert listed != per_command, cfg
        print("updater git update in an untrusted folder OK" + ("" if per_command else " (old git: added to global settings)"))
    finally:
        shutil.rmtree(work, ignore_errors=True)


if __name__ == "__main__":
    main()
