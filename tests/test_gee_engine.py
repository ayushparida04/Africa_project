import importlib
import sys

import pytest


def test_gee_engine_raises_when_gee_missing():
    sys.modules.pop("ee", None)
    module = importlib.import_module("app.services.gee_engine")
    if module.ee is not None:
        pytest.skip("earthengine-api installed; skipping missing-gee test")

    with pytest.raises(RuntimeError, match="Earth Engine is not available"):
        module.AedesEngine("test-project")
