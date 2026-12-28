"""Run the pilot locally. No switch in this entry point connects to a real project."""

import argparse
import os
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PILOT = ROOT / "tools/pilot"
PYTHON = ROOT / ".venv/bin/python"
PROJECT = "demo-saifen"


def wait(process, port):
    end = time.monotonic() + 120
    while process.poll() is None and time.monotonic() < end:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=1):
                return
        except OSError:
            time.sleep(0.25)
    raise RuntimeError(
        f"Falha ao iniciar o serviço local na porta {port}. Confira a versão do Java e do Firebase CLI."
    )


def check_ports():
    for port in (18080, 19099, 18421):
        with socket.socket() as sock:
            sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            sock.bind(("127.0.0.1", port))


def checks():
    python = str(PYTHON) if PYTHON.exists() else sys.executable
    for command in [
        ["node", "--test", "web/test/pilot/rules.mjs"],
        [
            "mobile/node_modules/.bin/tsc",
            "--noEmit",
            "--allowJs",
            "--jsx",
            "react-jsx",
            "--target",
            "es2022",
            "--module",
            "esnext",
            "--moduleResolution",
            "bundler",
            "--types",
            "vite/client",
            "--allowImportingTsExtensions",
            "--resolveJsonModule",
            "--strict",
            "--skipLibCheck",
            "src/pilot/main.tsx",
        ],
        [python, "web/test/pilot/candidate.py"],
        [python, "web/test/pilot/journey.py"],
        [python, "web/test/pilot/social.py"],
    ]:
        subprocess.run(command, cwd=ROOT, check=True, timeout=240)


def start(folder, check):
    check_ports()
    for filename in ("firebase.json", "firestore.rules"):
        shutil.copy(PILOT / filename, folder)
    env = {
        k: os.environ[k]
        for k in (
            "PATH",
            "JAVA_HOME",
            "TMPDIR",
            "FIREBASE_EMULATORS_PATH",
            "NODE_USE_SYSTEM_CA",
        )
        if k in os.environ
    }
    env.update(
        HOME=str(folder),
        XDG_CONFIG_HOME=str(folder),
        CI="true",
        FIREBASE_CLI_DISABLE_USAGE="true",
        NO_UPDATE_NOTIFIER="1",
    )
    procs = []
    try:
        with (folder / "emulators.log").open("w") as log:
            procs.append(
                subprocess.Popen(
                    [
                        "firebase",
                        "emulators:start",
                        "--only",
                        "auth,firestore",
                        "--project",
                        PROJECT,
                    ],
                    env=env,
                    stdout=log,
                    stderr=subprocess.STDOUT,
                    cwd=folder,
                )
            )
            wait(procs[0], 19099)
            wait(procs[0], 18080)
            procs.append(
                subprocess.Popen(
                    ["node", "tools/pilot/build.mjs", "serve", str(folder / "site")],
                    cwd=ROOT,
                )
            )
            wait(procs[1], 18421)
            if check:
                checks()
            else:
                print(
                    "Teste local em http://127.0.0.1:18421/ • Ctrl+C encerra e descarta as contas de teste.",
                    flush=True,
                )
                while all(proc.poll() is None for proc in procs):
                    time.sleep(1)
    finally:
        for proc in reversed(procs):
            if proc.poll() is None:
                proc.send_signal(signal.SIGINT)
                proc.wait(timeout=30)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    try:
        with tempfile.TemporaryDirectory(prefix="saifen-test-") as directory:
            start(Path(directory), parser.parse_args().check)
    except KeyboardInterrupt:
        pass
