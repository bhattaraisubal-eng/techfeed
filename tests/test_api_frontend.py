"""The React page is served at "/", without hiding any API route.

Needs the build (cd frontend && npm run build); skipped without it, so the
API's tests still run on a machine with no Node.
"""

import unittest

from fastapi.testclient import TestClient

from api.main import FRONTEND_DIR, app


@unittest.skipUnless(FRONTEND_DIR.is_dir(), "frontend not built: cd frontend && npm run build")
class FrontendTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)   # no `with`: no lifespan, no database needed

    def test_root_serves_the_page(self):
        response = self.client.get("/")
        self.assertEqual(response.status_code, 200)
        self.assertIn("text/html", response.headers["content-type"])
        self.assertIn('<div id="root">', response.text)

    def test_the_built_assets_are_served(self):
        page = self.client.get("/").text
        script = page.split('src="', 1)[1].split('"', 1)[0]      # /assets/index-<hash>.js
        self.assertTrue(script.startswith("/assets/"))
        self.assertEqual(self.client.get(script).status_code, 200)

    def test_api_routes_still_win(self):
        # The docs page is an API route registered before the mount.
        self.assertIn("swagger", self.client.get("/docs").text.lower())
        self.assertEqual(self.client.get("/openapi.json").json()["info"]["title"], "Tech Feed API")

    def test_an_unknown_api_path_is_still_a_json_404(self):
        response = self.client.get("/v1/nope")
        self.assertEqual((response.status_code, response.json()), (404, {"detail": "Not Found"}))
