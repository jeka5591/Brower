"""Build a self-contained directory bundle and archive it for distribution."""
import platform
import shutil
import subprocess
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[1]
system = platform.system()
icon = "assets/icon.ico" if system == "Windows" else "assets/icon.png"
subprocess.run([sys.executable, "-m", "PyInstaller", "--noconfirm", "--windowed",
                "--name", "Kivox", "--add-data", "assets:assets", "--icon", icon,
                "kivox.py"], cwd=root, check=True)
dist = root / "dist"
name = f"Kivox-{system}-{platform.machine()}"
if system == "Darwin":
    subprocess.run(["ditto", "-c", "-k", "--keepParent", "Kivox.app", name + ".zip"],
                   cwd=dist, check=True)
else:
    shutil.make_archive(str(dist / name), "zip" if system == "Windows" else "gztar",
                        root_dir=dist, base_dir="Kivox")
