"""Üretim giriş noktası: `uvicorn app.server:app`"""

import logging

from app.core.config import get_settings
from app.main import create_app

logging.basicConfig(level=get_settings().log_level.upper(), format="%(asctime)s %(levelname)s %(name)s: %(message)s")
app = create_app()
