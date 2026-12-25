"""Regression cases for public asset confinement and authenticated outbound work."""
import importlib.util
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from bs4 import BeautifulSoup
from PIL import Image, UnidentifiedImageError

ROOT = Path(__file__).resolve().parents[1]


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, ROOT / path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


successor = load('audit_successor', 'successor/build.py')
legacy = load('audit_legacy', 'tools/site.py')
mal = load('audit_mal', 'tools/sync_myanimelist.py')


class AssetConfinement(unittest.TestCase):
    def test_symlinked_asset_ancestor_is_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'private/images').mkdir(parents=True)
            try:
                (root / 'static').symlink_to(root / 'private', target_is_directory=True)
            except OSError:
                self.skipTest('Symlinks unavailable on this account')
            with patch.object(successor, 'ROOT', root), self.assertRaises(ValueError):
                successor.validate_public_assets(root / 'static/images')

    def test_active_and_ambiguous_link_schemes_are_rejected(self):
        for url in ['javascript:alert(1)', 'data:text/html,test', '//example.org', '/\\example.org', '/about/\n']:
            with self.subTest(url=url), self.assertRaises(ValueError):
                successor.link(url, 'Untrusted title')

    def test_both_builders_reject_symlinked_public_files(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            assets = root / 'assets'
            assets.mkdir()
            private = root / 'private.txt'
            private.write_text('private sentinel')
            try:
                (assets / 'leak.txt').symlink_to(private)
            except OSError:
                self.skipTest('Symlinks unavailable on this account')
            for builder in (successor, legacy):
                with self.subTest(builder=builder.__name__), patch.object(builder, 'ROOT', root):
                    with self.assertRaises(ValueError):
                        builder.validate_public_assets(assets)

    def test_ordinary_public_files_remain_supported(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'images').mkdir()
            (root / 'images/example.webp').write_bytes(b'public image')
            with patch.object(successor, 'ROOT', root):
                successor.validate_public_assets(root / 'images')


class LocalImageBoundary(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.static = self.root / 'static'
        self.static.mkdir()
        self.private = self.root / 'private.png'
        Image.new('RGB', (13, 17)).save(self.private)

    def render_legacy(self, src):
        with patch.object(legacy, 'ROOT', self.root):
            result = legacy.optimise_html(f'<main><img src="{src}" alt="fixture"></main>', '/page/', {})
        return BeautifulSoup(result, 'html.parser').img

    def test_parent_traversal_never_opens_out_of_tree_raster(self):
        # The original builder reads the private fixture's 13x17 dimensions.
        with patch.object(legacy.Image, 'open', wraps=Image.open) as decoder:
            img = self.render_legacy('../private.png')
            decoder.assert_not_called()
        self.assertEqual((img['width'], img['height']), ('225', '320'))

    def test_percent_encoded_traversal_and_symlink_never_open_decoder(self):
        with patch.object(legacy.Image, 'open', wraps=Image.open) as decoder:
            self.render_legacy('%2e%2e/private.png')
            decoder.assert_not_called()
        try:
            (self.static / 'link.png').symlink_to(self.private)
        except OSError:
            self.skipTest('Symlinks unavailable on this account')
        with patch.object(legacy.Image, 'open', wraps=Image.open) as decoder:
            self.render_legacy('/link.png')
            decoder.assert_not_called()

    def test_existing_public_image_dimensions_remain_exact(self):
        for filename, fmt in [('visible.png', 'PNG'), ('visible.webp', 'WEBP'), ('visible.jpg', 'JPEG')]:
            with self.subTest(filename=filename):
                Image.new('RGB', (31, 19)).save(self.static / filename, format=fmt)
                img = self.render_legacy('/' + filename)
                self.assertEqual((img['width'], img['height']), ('31', '19'))

    def test_mislabeled_tiff_is_not_decoded_as_legacy_png(self):
        Image.new('RGB', (8, 8)).save(self.static / 'mislabeled.png', format='TIFF')
        with self.assertRaises(UnidentifiedImageError):
            self.render_legacy('/mislabeled.png')

    def test_successor_mislabeled_webp_is_rejected(self):
        staging = self.root / 'stage'
        (staging / 'assets/images').mkdir(parents=True)
        Image.new('RGB', (16, 12)).save(staging / 'assets/images/mislabeled.webp', format='PNG')
        with self.assertRaises(UnidentifiedImageError):
            successor.prepare_images(staging)

    def test_successor_mislabeled_markdown_image_is_rejected(self):
        Image.new('RGB', (8, 8)).save(self.static / 'mislabeled.png', format='TIFF')
        with patch.object(successor, 'ROOT', self.root), self.assertRaises(UnidentifiedImageError):
            successor.render_markdown('![fixture](/mislabeled.png)')


class OutboundMAL(unittest.TestCase):
    def test_private_and_external_destinations_are_rejected_before_network(self):
        for url in ['http://127.0.0.1/private', 'https://example.org/v2/users/kaz/animelist',
                    'https://api.myanimelist.net.example.org/v2/users/kaz/animelist',
                    'https://user:pass@api.myanimelist.net/v2/users/kaz/animelist',
                    'https://api.myanimelist.net:444/v2/users/kaz/animelist',
                    'https://api.myanimelist.net/v2/users/kaz/animelist#fragment']:
            with self.subTest(url=url), patch.object(mal.urllib.request, 'build_opener') as opener:
                with self.assertRaises(ValueError):
                    mal.request_json(url, 'public-test-client-id')
                opener.assert_not_called()

    def test_pagination_cannot_send_headers_to_another_host(self):
        with patch.object(mal, 'request_json', return_value={'data': [], 'paging': {'next': 'http://127.0.0.1/private'}}) as request:
            with self.assertRaises(ValueError):
                mal.fetch_list('kaz', 'public-test-client-id')
            self.assertEqual(request.call_count, 1)

    def test_pagination_cycles_stop(self):
        def repeated(url, _client):
            return {'data': [], 'paging': {'next': url}}
        with patch.object(mal, 'request_json', side_effect=repeated) as request:
            with self.assertRaises(ValueError):
                mal.fetch_list('kaz', 'public-test-client-id')
            self.assertEqual(request.call_count, 1)

    def test_pagination_cannot_switch_users(self):
        with patch.object(mal, 'request_json', return_value={'data': [], 'paging': {'next': 'https://api.myanimelist.net/v2/users/other/animelist'}}):
            with self.assertRaises(ValueError):
                mal.fetch_list('kaz', 'public-test-client-id')

    def test_valid_pagination_preserves_results(self):
        with patch.object(mal, 'request_json', side_effect=[{'data': [{'node': {'id': 1}}], 'paging': {'next': 'https://api.myanimelist.net/v2/users/kaz/animelist?offset=1'}}, {'data': [{'node': {'id': 2}}]}]):
            self.assertEqual(len(mal.fetch_list('kaz', 'public-test-client-id')), 2)

    def test_redirects_are_refused(self):
        with self.assertRaises(ValueError):
            mal.NoRedirect().redirect_request(None, None, 302, 'Found', {}, 'https://example.org/')
