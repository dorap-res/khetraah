import os
import subprocess
import sys
from pathlib import Path

import pytest

from khetraah_api import localenv

PREFIX = "KHX_LOCALENV_"
SRC = Path(__file__).resolve().parents[1] / "src"


def write(path: Path, text: str, *, newline: str = "\n", bom: bool = False) -> Path:
    data = text.replace("\n", newline).encode("utf-8")
    path.write_bytes(b"\xef\xbb\xbf" + data if bom else data)
    return path


@pytest.fixture(autouse=True)
def local_process(monkeypatch):
    """A local development process. Each test picks its file; conftest's switch is lifted."""
    monkeypatch.delenv("APP_ENV", raising=False)
    monkeypatch.delenv(localenv.ENV_FILE_VAR, raising=False)
    yield
    # load() writes os.environ directly, so remove what the tests set.
    for name in [key for key in os.environ if key.upper().startswith(PREFIX)]:
        del os.environ[name]


def test_parse_reads_values_quotes_comments_and_export(tmp_path):
    lines = [
        "# a comment",
        "   # an indented comment",
        "",
        "PLAIN=value",
        "  SPACED  =   padded value   ",
        "export EXPORTED=yes",
        "export\tTABBED=tab",
        'DOUBLE="  keep # and spaces  "',
        "SINGLE='$HOME \"x\" \\n'",
        'NESTED="say "hi""',
        'QUOTED_COMMENT="value" # trailing comment',
        "INLINE=value # trailing comment",
        "TAB_COMMENT=value\t# trailing comment",
        "HASH=abc#def",
        "URL=https://example.test/a?b=c#frag",
        "EQUALS=a=b==c",
        "EMPTY=",
        "EMPTY_COMMENT= # nothing here",
        'EMPTY_QUOTES=""',
        "REPEATED=first",
        "REPEATED=last",
        # Malformed lines are skipped.
        "NO_EQUALS",
        "export",
        "1DIGIT=x",
        "BAD-NAME=x",
        "TWO WORDS=x",
        "=no name",
        'UNTERMINATED="abc',
        'TRAILING="abc"junk',
        "NUL=a\0b",
    ]
    path = write(tmp_path / "local.env", "\n".join(lines))
    assert localenv.parse(path) == {
        "PLAIN": "value",
        "SPACED": "padded value",
        "EXPORTED": "yes",
        "TABBED": "tab",
        "DOUBLE": "  keep # and spaces  ",
        "SINGLE": '$HOME "x" \\n',
        "NESTED": 'say "hi"',
        "QUOTED_COMMENT": "value",
        "INLINE": "value",
        "TAB_COMMENT": "value",
        "HASH": "abc#def",
        "URL": "https://example.test/a?b=c#frag",
        "EQUALS": "a=b==c",
        "EMPTY": "",
        "EMPTY_COMMENT": "",
        "EMPTY_QUOTES": "",
        "REPEATED": "last",
    }


def test_parse_handles_crlf_and_a_byte_order_mark(tmp_path):
    text = 'FIRST=one\nSECOND="two"\nTHIRD=three # note\n'
    path = write(tmp_path / "windows.env", text, newline="\r\n", bom=True)
    assert localenv.parse(path) == {"FIRST": "one", "SECOND": "two", "THIRD": "three"}


def test_parse_returns_nothing_for_a_missing_or_unreadable_file(tmp_path):
    assert localenv.parse(tmp_path / "missing.env") == {}
    assert localenv.parse(tmp_path) == {}
    (tmp_path / "binary.env").write_bytes(b"NAME=\xff\xfe\n")
    assert localenv.parse(tmp_path / "binary.env") == {}


def test_load_sets_only_variables_that_are_missing(tmp_path, monkeypatch):
    path = write(
        tmp_path / "local.env",
        f"{PREFIX}NEW=from file\n{PREFIX}SET=from file\n{PREFIX}EMPTY=from file\n",
    )
    monkeypatch.setenv(f"{PREFIX}SET", "from environment")
    monkeypatch.setenv(f"{PREFIX}EMPTY", "")
    assert localenv.load(path) == 1
    assert os.environ[f"{PREFIX}NEW"] == "from file"
    assert os.environ[f"{PREFIX}SET"] == "from environment"
    assert os.environ[f"{PREFIX}EMPTY"] == ""
    assert localenv.load(path) == 0


@pytest.mark.parametrize("app_env", [None, "", "development", "Local", " DEVELOPMENT "])
def test_load_runs_for_local_development(tmp_path, monkeypatch, app_env):
    path = write(tmp_path / "local.env", f"{PREFIX}VALUE=1\n")
    if app_env is not None:
        monkeypatch.setenv("APP_ENV", app_env)
    assert localenv.load(path) == 1
    assert os.environ[f"{PREFIX}VALUE"] == "1"


@pytest.mark.parametrize(
    "app_env", ["test", "demo", "preprod", "production", "PRODUCTION", "staging"]
)
def test_load_never_runs_outside_local_development(tmp_path, monkeypatch, app_env):
    write(tmp_path / ".env", f"{PREFIX}VALUE=1\n")
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("APP_ENV", app_env)
    assert localenv.load() == 0
    assert localenv.load(tmp_path / ".env") == 0
    assert f"{PREFIX}VALUE" not in os.environ


@pytest.mark.parametrize("switch", ["", "  "])
def test_an_empty_switch_turns_loading_off(tmp_path, monkeypatch, switch):
    write(tmp_path / ".env", f"{PREFIX}VALUE=1\n")
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv(localenv.ENV_FILE_VAR, switch)
    assert localenv.load() == 0
    assert f"{PREFIX}VALUE" not in os.environ


def test_default_file_is_dotenv_in_the_current_directory(tmp_path, monkeypatch):
    write(tmp_path / ".env", f"{PREFIX}VALUE=from cwd\n")
    monkeypatch.chdir(tmp_path)
    assert localenv.load() == 1
    assert os.environ[f"{PREFIX}VALUE"] == "from cwd"


def test_switch_names_another_file(tmp_path, monkeypatch):
    write(tmp_path / ".env", f"{PREFIX}VALUE=from cwd\n")
    other = write(tmp_path / "other.env", f"{PREFIX}VALUE=from other\n")
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv(localenv.ENV_FILE_VAR, str(other))
    assert localenv.load() == 1
    assert os.environ[f"{PREFIX}VALUE"] == "from other"


def test_explicit_path_is_read_instead_of_the_default(tmp_path, monkeypatch):
    write(tmp_path / ".env", f"{PREFIX}VALUE=from cwd\n")
    chosen = write(tmp_path / "chosen.env", f"{PREFIX}VALUE=chosen\n")
    monkeypatch.chdir(tmp_path)
    # The switch only governs the default lookup.
    monkeypatch.setenv(localenv.ENV_FILE_VAR, "")
    assert localenv.load(str(chosen)) == 1
    assert os.environ[f"{PREFIX}VALUE"] == "chosen"


def test_missing_file_loads_nothing(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    assert localenv.load() == 0
    assert localenv.load(tmp_path / "missing.env") == 0
    monkeypatch.setenv(localenv.ENV_FILE_VAR, str(tmp_path / "missing.env"))
    assert localenv.load() == 0


@pytest.mark.parametrize("app_env", [None, "test"])
def test_uvicorn_entry_point_reads_the_file_before_building_the_app(tmp_path, app_env):
    brand = "Env File Cooperative"
    path = write(tmp_path / "local.env", f'TENANT_BRAND_NAME="{brand}"\n')
    env = {
        key: value
        for key, value in os.environ.items()
        if key not in ("APP_ENV", "TENANT_BRAND_NAME")
    }
    env[localenv.ENV_FILE_VAR] = str(path)
    env["PYTHONPATH"] = os.pathsep.join(filter(None, (str(SRC), os.environ.get("PYTHONPATH"))))
    if app_env is not None:
        env["APP_ENV"] = app_env
    code = (
        "import logging; logging.basicConfig(level=logging.INFO, format='%(message)s'); "
        "from khetraah_api.main import app; "
        "print(app.state.platform.registry.tenant.tenant_brand_name)"
    )
    result = subprocess.run(
        [sys.executable, "-c", code],
        cwd=tmp_path,
        env=env,
        capture_output=True,
        text=True,
        timeout=120,
        check=False,
    )
    assert result.returncode == 0, result.stderr
    loaded = [line for line in result.stderr.splitlines() if "local env file" in line]
    if app_env is None:
        assert result.stdout.strip() == brand
        assert loaded == ["Variables loaded from the local env file: 1"]
    else:
        assert result.stdout.strip() != brand
        assert loaded == []
    # Only the count is logged, never names or values.
    assert "TENANT_BRAND_NAME" not in result.stderr
    assert brand not in result.stderr
