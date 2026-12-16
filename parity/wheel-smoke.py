"""Run an installed-wheel smoke check with executable discovery disabled."""

import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

CHECK = """
from importlib.metadata import version
import shutil
import sqlite3
from pathlib import Path
from tempfile import TemporaryDirectory
from arow_contract.domain import RailwaySectionId, parse_milestone_label
from arow_contract.reference import RailwayReferenceRepository
from arow_contract.search import normalize_search_text
from arow_contract.wire import validate_railway_record

assert shutil.which('node') is None
assert version('arow-contract') == __import__('sys').argv[1]
assert parse_milestone_label('001+100').position_meters == 1100
assert normalize_search_text(' Épinay ') == 'epinay'
validate_railway_record({
    'line_code': '001000', 'section_rank': 1, 'position_m': 1100,
    'label': '001+100', 'coordinates': {'lat': 48, 'lon': 2},
})
with TemporaryDirectory() as directory:
    path = Path(directory) / 'reference.sqlite'
    connection = sqlite3.connect(path)
    connection.close()
    with RailwayReferenceRepository(path) as reference:
        try:
            reference.find_railway_milestone_bounds(RailwaySectionId('001000', 1))
        except sqlite3.OperationalError as error:
            assert 'no such table' in str(error)
        else:
            raise AssertionError('The repository must report a database failure')
"""


if __name__ == "__main__":
    version = json.loads(
        (Path(__file__).resolve().parents[1] / "package.json").read_text()
    )["version"]
    with tempfile.TemporaryDirectory() as workspace:
        subprocess.run(
            [sys.executable, "-I", "-c", CHECK, version],
            cwd=workspace,
            env={**os.environ, "PATH": ""},
            check=True,
        )
