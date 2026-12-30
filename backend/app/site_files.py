"""Serves the built website from the API's own address (production image).

One address for both means one container to host, no cross-origin setup, and
one place that sets the page's security headers.
"""
from pathlib import Path

from starlette.exceptions import HTTPException
from starlette.staticfiles import StaticFiles

# What the pages may load: our own files, Google Fonts, Google sign-in.
PAGE_HEADERS = {
    "Content-Security-Policy": "; ".join([
        "default-src 'self'",
        "script-src 'self' https://accounts.google.com/gsi/client",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com/gsi/style",
        "font-src 'self' https://fonts.gstatic.com",
        "img-src 'self' data: blob:",
        "connect-src 'self' data: blob: https://accounts.google.com/gsi/",
        "frame-src https://accounts.google.com/gsi/",
        "worker-src 'self' blob:",
        "object-src 'none'",
        "base-uri 'self'",
        "frame-ancestors 'none'",
    ]),
    # Google sign-in checks which site is asking, so pages must say it.
    "Referrer-Policy": "strict-origin-when-cross-origin",
}


class SiteFiles(StaticFiles):
    """Static files where any page address (/projects/123) gets index.html."""

    def __init__(self, directory: Path):
        super().__init__(directory=directory, html=True)

    async def get_response(self, path: str, scope):
        path = path.replace("\\", "/")
        if path == "api" or path.startswith("api/"):
            raise HTTPException(status_code=404)
        try:
            response = await super().get_response(path, scope)
        except HTTPException as exc:
            # A missing build file is an error; anything else is a page.
            if exc.status_code != 404 or path.startswith("assets/"):
                raise
            response = await super().get_response("index.html", scope)
        # Build files have their content's hash in the name and never change.
        cache = "public, max-age=31536000, immutable" if path.startswith("assets/") else "no-cache"
        response.headers["Cache-Control"] = cache
        for header, value in PAGE_HEADERS.items():
            response.headers[header] = value
        return response
