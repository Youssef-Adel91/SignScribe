"""ServerLink content calls against the real Node server (skipped when node is not installed)."""
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent))
from server_link import ServerLink  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]


@pytest.fixture
def server(tmp_path):
    if not shutil.which("node"):
        pytest.skip("node is not installed")
    env = dict(os.environ, WS_PORT="0", TCP_PORT="0", CONTENT_DIR=str(tmp_path / "content"), SENTENCE_PROVIDER="offline")
    p = subprocess.Popen(["node", "server/index.ts"], cwd=ROOT, env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    port = None
    deadline = time.time() + 20
    while time.time() < deadline and port is None:
        line = p.stdout.readline()
        m = re.search(r"TCP [\d.]+:(\d+)", line or "")
        if m:
            port = int(m.group(1))
    if port is None:
        p.kill()
        pytest.fail("server did not start")
    yield port, tmp_path / "content"
    p.kill()
    p.wait(5)


def test_put_list_hide_delete_and_file_on_disk(server):
    port, folder = server
    link = ServerLink("127.0.0.1", port)
    a = link.content_put("sara", "Clinic", "Nurse", "heart", item_id="u1")
    assert a["ok"] and a["content"]["Clinic"]["added"] == [{"id": "u1", "word": "Nurse", "icon": "heart"}]
    assert not link.content_put("sara", "Clinic", "nurse", item_id="u2")["ok"]  # duplicate
    assert link.content_hide("sara", "Clinic", "Doctor")["content"]["Clinic"]["hidden"] == ["doctor"]
    assert link.content_list("omar")["content"]["Clinic"]["added"] == []  # other user
    assert (folder / "sara.json").exists()
    assert link.content_delete("sara", "Clinic", "u1")["content"]["Clinic"]["added"] == []
    link.close()
