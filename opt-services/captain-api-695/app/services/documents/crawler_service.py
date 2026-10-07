import logging
import xml.etree.ElementTree as ET
from urllib.parse import urljoin, urlparse

import requests
from bs4 import BeautifulSoup

logger = logging.getLogger(__name__)

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"
    ),
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
}
TIMEOUT = 15


MAX_CRAWL_PAGES = 25


def discover_pages(url: str) -> list[str]:
    """Every page to read for a submitted URL: the URL itself plus the same-host
    links found on it (one level deep), capped at ``MAX_CRAWL_PAGES``.

    Mirrors Chatwoot's Captain::Documents::CrawlJob#pages_for —
    ``([external_link] + SimplePageCrawlService#page_links).uniq.first(25)``.
    Discovery follows on-page anchors on the same host only, so one submitted
    link never turns into an unbounded walk of the open web. Falls back to the
    sitemap when the page itself yields no links.
    """
    links = _same_host_links(url)
    if not links:
        links = _try_sitemap(url)

    ordered = list(dict.fromkeys([_normalize(url), *[_normalize(link) for link in links]]))
    return ordered[:MAX_CRAWL_PAGES]


def _normalize(url: str) -> str:
    return (url or "").split("#", 1)[0].rstrip("/")


# Back-compat alias: older callers passed a page cap; discovery now always
# follows Chatwoot and caps at MAX_CRAWL_PAGES.
def get_page_links(url: str, max_pages: int | None = None) -> list[str]:
    return discover_pages(url)


def _same_host_links(url: str) -> list[str]:
    """Absolute URLs of same-host <a href> links on the given page."""
    try:
        resp = requests.get(url, headers=HEADERS, timeout=TIMEOUT)
        resp.raise_for_status()
    except Exception as e:
        logger.warning(f"Failed to fetch {url} for link discovery: {e}")
        return []

    host = urlparse(url).netloc
    soup = BeautifulSoup(resp.text, "html.parser")
    found = []
    for anchor in soup.find_all("a", href=True):
        href = anchor["href"].strip()
        if not href or href.startswith(("#", "mailto:", "tel:", "javascript:")):
            continue
        absolute = urljoin(url, href)
        parsed = urlparse(absolute)
        if parsed.scheme in ("http", "https") and parsed.netloc == host:
            found.append(absolute.split("#", 1)[0].rstrip("/"))
    return list(dict.fromkeys(found))


def _try_sitemap(url: str) -> list[str]:
    base = f"{urlparse(url).scheme}://{urlparse(url).netloc}"
    for sitemap_url in [f"{base}/sitemap.xml", f"{base}/sitemap_index.xml"]:
        try:
            resp = requests.get(sitemap_url, headers=HEADERS, timeout=TIMEOUT)
            if resp.ok and "xml" in resp.headers.get("content-type", ""):
                return _parse_sitemap_xml(resp.text)
        except Exception:
            pass
    return []


def _parse_sitemap_xml(xml_text: str) -> list[str]:
    urls = []
    try:
        root = ET.fromstring(xml_text)
        ns = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}
        for loc in root.findall(".//sm:loc", ns):
            if loc.text:
                urls.append(loc.text.strip())
    except ET.ParseError:
        pass
    return urls


def extract_text_from_url(url: str) -> str:
    """Fetch a URL and return clean readable text."""
    try:
        resp = requests.get(url, headers=HEADERS, timeout=TIMEOUT)
        resp.raise_for_status()
        return _extract_text_from_html(resp.text)
    except Exception as e:
        logger.warning(f"Failed to fetch {url}: {e}")
        return ""


def _extract_text_from_html(html: str) -> str:
    soup = BeautifulSoup(html, "html.parser")
    for tag in soup(["script", "style", "nav", "footer", "header", "aside", "noscript"]):
        tag.decompose()
    text = soup.get_text(separator="\n")
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    return "\n".join(lines)[:200_000]  # cap at 200k chars per page
