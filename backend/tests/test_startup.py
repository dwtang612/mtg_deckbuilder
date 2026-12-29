"""What the API loads before it can answer its first visitor."""

import subprocess
import sys
from pathlib import Path


def test_the_claude_library_is_not_loaded_at_start():
    """It is large, and the service starts while somebody waits (Cloud Run sleeps when idle)."""
    code = "import sys, app.main; print('anthropic' in sys.modules)"
    backend = Path(__file__).parent.parent
    run = subprocess.run([sys.executable, "-c", code], cwd=backend, capture_output=True, text=True)
    assert run.stdout.strip() == "False", run.stderr
