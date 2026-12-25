"""Offline PHP counter regression checks; all requests use a disposable fixture."""
import concurrent.futures
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

HERE = Path(__file__).resolve().parent
PHP = os.environ.get("PHP_BINARY") or shutil.which("php")


@unittest.skipUnless(PHP, "PHP CLI is required to exercise the counter")
class VisitorCounterTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        public = Path(self.temp.name) / "public"
        self.api = public / "api" / "visitors"
        shutil.copytree(HERE / "public" / "api" / "visitors", self.api)
        self.data = public / "data" / "visitors_counter.json"
        self.data.parent.mkdir()

    def request(self, method, endpoint):
        code = 'register_shutdown_function(static function(){echo "\\nSTATUS:" . http_response_code();});'
        code += '$_SERVER["REQUEST_METHOD"]=$argv[1]; require $argv[2];'
        run = subprocess.run([PHP, "-n", "-r", code, method, str(self.api / endpoint)], capture_output=True, text=True, check=True)
        payload, status = run.stdout.rsplit("\nSTATUS:", 1)
        return int(status), json.loads(payload)

    def test_initial_and_valid_counter(self):
        self.assertEqual(self.request("GET", "index.php")[1]["count"], 0)
        self.assertFalse(self.data.exists())
        self.assertEqual(self.request("POST", "hit/index.php")[1]["count"], 1)
        self.assertEqual(self.request("GET", "index.php")[1]["count"], 1)
        self.assertEqual(self.request("GET", "hit/index.php")[0], 405)
        self.assertEqual(self.request("POST", "index.php")[0], 405)

    def test_corrupted_or_partial_data_is_not_reset(self):
        for invalid in (b"", b'{"count":87', b'{"count":88,"updatedAt":null}', b'{"count":-1,"updatedAt":"2026-12-24T00:00:00+00:00"}'):
            self.data.write_bytes(invalid)
            for method, endpoint in (("GET", "index.php"), ("POST", "hit/index.php")):
                with self.subTest(invalid=invalid, method=method):
                    self.assertEqual(self.request(method, endpoint)[0], 500)
                    self.assertEqual(self.data.read_bytes(), invalid)

    def test_concurrent_increments_are_not_lost(self):
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(lambda _: self.request("POST", "hit/index.php"), range(48)))
        self.assertEqual(sorted(count["count"] for status, count in results if status == 200), list(range(1, 49)))
        self.assertEqual(self.request("GET", "index.php")[1]["count"], 48)
        self.assertEqual(list(self.data.parent.glob("visitors-counter-*")), [])

    def test_orphaned_staging_file_does_not_replace_valid_count(self):
        self.assertEqual(self.request("POST", "hit/index.php")[1]["count"], 1)
        (self.data.parent / "visitors-counter-interrupted").write_bytes(b'{"count":')
        self.assertEqual(self.request("GET", "index.php")[1]["count"], 1)
        self.assertEqual(self.request("POST", "hit/index.php")[1]["count"], 2)


if __name__ == "__main__":
    unittest.main()
