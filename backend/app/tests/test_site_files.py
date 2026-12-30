"""The production image serves the website and the API from one address."""
import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from app.site_files import SiteFiles


@pytest.fixture
async def site(tmp_path):
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<title>ArchiAI</title>")
    (tmp_path / "assets" / "index-abc.js").write_text("1")
    (tmp_path.parent / "secret.txt").write_text("secret")
    app = FastAPI()
    app.mount("/", SiteFiles(tmp_path))
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        yield client


async def test_every_page_address_opens_the_app_and_is_not_cached(site):
    for path in ("/", "/projects/123", "/shared/a.b"):
        page = await site.get(path)
        assert page.status_code == 200 and "ArchiAI" in page.text
        assert page.headers["cache-control"] == "no-cache"
        assert "frame-ancestors 'none'" in page.headers["content-security-policy"]


async def test_build_files_are_cached_and_missing_ones_are_not_the_page(site):
    assert "immutable" in (await site.get("/assets/index-abc.js")).headers["cache-control"]
    assert (await site.get("/assets/gone.js")).status_code == 404


async def test_unknown_api_paths_and_files_outside_the_site_are_not_served(site):
    assert (await site.get("/api/nope")).status_code == 404
    assert "secret" not in (await site.get("/..%2Fsecret.txt")).text
