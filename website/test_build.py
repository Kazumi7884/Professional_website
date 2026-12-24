"""Deterministic regression tests for the complete public website build."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json
import unittest
from zipfile import ZipFile
import build


class WebsiteTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = TemporaryDirectory()
        cls.output = build.populate(Path(cls.temp.name))

    @classmethod
    def tearDownClass(cls):
        cls.temp.cleanup()

    def test_every_reference_file(self):
        actual = build.hashes(self.output)
        for route, digest in build.read_json('reference-sha256.json').items():
            with self.subTest(route=route):
                self.assertEqual(actual[route], digest)

    def test_route_set(self):
        self.assertEqual(set(build.hashes(self.output)), set(build.read_json('reference-sha256.json')))
        self.assertEqual(len(build.read_json('pages.json')), 82)

    def test_no_unexpanded_templates(self):
        for route in build.read_json('pages.json'):
            with self.subTest(route=route):
                html = (self.output / route).read_bytes().decode('utf-8')
                self.assertNotIn('<!-- include: ', html)
                self.assertIn('<main', html.lower())
                self.assertIn('</html>', html.lower())

    def test_every_data_file_is_valid_json(self):
        for route in self.output.rglob('*.json'):
            with self.subTest(route=route):
                json.loads(route.read_bytes())

    def test_public_counter_is_code_not_state(self):
        self.assertTrue((self.output / 'api/visitors/index.php').is_file())
        self.assertTrue((self.output / 'api/visitors/hit/index.php').is_file())
        self.assertFalse((self.output / 'data/visitors_counter.json').exists())

    def test_path_traversal_rejected(self):
        for path in ['../private', '/absolute', 'C:/private', 'a\\b']:
            with self.subTest(path=path), self.assertRaises(ValueError):
                build.safe_path(self.output, path)

    def test_package_matches_build(self):
        build.package()
        with ZipFile(build.ARCHIVE) as archive:
            self.assertEqual(set(archive.namelist()), set(build.hashes(self.output)))
            for route in archive.namelist():
                with self.subTest(route=route):
                    self.assertEqual(archive.read(route), (self.output / route).read_bytes())


if __name__ == '__main__':
    unittest.main()

