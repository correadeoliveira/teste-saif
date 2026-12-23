#!/usr/bin/env python3
"""Publica os dados SSP validados na instância configurada do Supabase."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from saifen_pipeline.integrations.supabase import main  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(main())
