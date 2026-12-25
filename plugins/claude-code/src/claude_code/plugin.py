import sys
from pathlib import Path

SDK = Path(__file__).resolve().parents[4] / "packages" / "plugin-sdk" / "src"
if str(SDK) not in sys.path:
    sys.path.insert(0, str(SDK))

from rivet_plugin_sdk import declare_unit


def declared_unit() -> str:
    return declare_unit("dollars")
