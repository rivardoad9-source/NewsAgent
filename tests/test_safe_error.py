"""Token dan kunci API tidak boleh muncul di pesan error jaringan."""
import os
import sys
import unittest
from pathlib import Path
from unittest import mock

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from src import telegram_bot  # noqa: E402
from src.providers import fmp, fred  # noqa: E402
from src.safe_error import scrub  # noqa: E402

ENV = {"TELEGRAM_BOT_TOKEN": "111:AAPALSU-x_y", "TELEGRAM_CHAT_ID": "1", "FRED_API_KEY": "KUNCIPALSU", "FMP_API_KEY": "KUNCIPALSU"}


def fail(url, params=None, **_):
    full = requests.Request("GET", url, params=params).prepare().url
    raise requests.ConnectionError(f"Max retries exceeded with url: {full} (Caused by X)")


class NoSecretsInErrors(unittest.TestCase):
    def test_network_errors_hide_credentials(self):
        with mock.patch.dict(os.environ, ENV), mock.patch("requests.get", fail), mock.patch("requests.post", fail):
            details = [telegram_bot._send("x").detail, telegram_bot.check_connection().detail,
                       fred.get_observations("X").detail, fmp.get_quote("X").detail]
        for detail in details:
            self.assertIn("ConnectionError", detail)
            self.assertIn("***", detail)
            self.assertNotIn("PALSU", detail)

    def test_ordinary_text_is_kept(self):
        self.assertEqual(scrub("HTTP 404 for https://x.test/a?series_id=CPI&limit=5"), "HTTP 404 for https://x.test/a?series_id=CPI&limit=5")


if __name__ == "__main__":
    unittest.main()
