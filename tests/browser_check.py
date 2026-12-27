"""Offline, end-to-end browser validation. Run with --capture to refresh the README."""

from __future__ import annotations

import csv
import json
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import Page, expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
URL = (ROOT / "docs/index.html").as_uri()


def file_from(page: Page, action: str, path: Path):
    page.click("#export")
    with page.expect_download() as result:
        page.click(action)
    result.value.save_as(path)


def click_map(page: Page, fx: float, fy: float):
    page.locator("#map").scroll_into_view_if_needed()
    rect = page.locator("#map").bounding_box()
    assert rect
    page.mouse.click(rect["x"] + rect["width"] * fx, rect["y"] + rect["height"] * fy)


def inspect(page: Page, size: int, tmp: Path) -> None:
    page.set_default_timeout(6500)
    page.goto(URL, wait_until="networkidle")
    assert page.locator("#distance").inner_text() == "31.8"
    assert page.locator("#served").inner_text() == "18"
    assert page.locator(".marker").count() == 18
    assert page.locator(".route-summary").count() == 3
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    if size == 1440 and "--capture" in sys.argv:
        page.screenshot(path=ROOT / "docs/preview.png", full_page=True)
    page.click("[data-method=baseline]")
    assert page.locator("#distance").inner_text() == "34.8"
    page.click("[data-method=optimized]")
    page.locator(".route-summary").first.click()
    assert page.locator("#routes .stop-link").count() == 6
    page.click("#show-all")
    page.click("#play")
    page.wait_for_selector("#vans g")
    page.click("#play")
    page.locator("#scrub").focus()
    page.keyboard.press("End")
    assert page.locator("#clock").inner_text() == "09:01"
    assert "18 / 18" in page.locator("#progress").inner_text()
    page.click("#central")
    assert page.locator("#central").get_attribute("aria-pressed") == "true"
    assert "中桥封闭" in page.locator("#land").text_content()
    page.click("#north")
    page.click("#south")
    assert page.locator("#missed").is_visible()
    assert "跨江道路不通" in page.locator("#missed").inner_text()
    page.click("#reset")
    assert page.locator("#distance").inner_text() == "31.8"
    page.select_option("#scene", "1")
    assert page.locator("#served").inner_text() == "19"
    page.select_option("#scene", "2")
    page.click("[data-method=exact]")
    assert page.locator("#distance").inner_text() == "24.0"
    page.select_option("#scene", "3")
    assert page.locator("#served").inner_text() == "6"
    page.click("[data-method=exact]")
    assert page.locator("#served").inner_text() == "7"
    page.select_option("#scene", "0")
    page.click("#help")
    assert page.locator("#guide").is_visible()
    page.get_by_role("button", name="关闭说明").click()
    assert not page.locator("#guide").is_visible()
    page.click("#zoom-in")
    assert "zoomed" in page.locator("#map").get_attribute("class")
    page.click("#fit")
    page.locator(".marker[data-id='1']").click()
    assert page.locator("#editor").is_visible()
    page.fill("#stop-open", "09:00")
    page.fill("#stop-close", "08:05")
    page.click("#stop-form [type=submit]")
    assert page.locator("#form-error").inner_text()
    page.fill("#stop-open", "08:00")
    page.fill("#stop-close", "09:00")
    page.fill("#stop-name", "=2+3")
    page.fill("#stop-load", "20")
    page.click("#stop-form [type=submit]")
    assert "超过单车容量" in page.locator("#missed").inner_text()
    page.locator(".marker[data-id='1']").click()
    original = page.locator("#coordinates").inner_text()
    page.click("#move")
    click_map(page, 0.4, 0.6)
    assert page.locator("#coordinates").inner_text() != original
    page.click("#stop-form [type=submit]")
    page.click("#add")
    click_map(page, 0.6, 0.4)
    page.fill("#stop-name", 'A&B <test> "01"')
    page.click("#stop-form [type=submit]")
    assert page.locator(".marker").count() == 19
    file_from(page, "#save-scene", tmp / "scenario.json")
    file_from(page, "#save-report", tmp / "report.json")
    file_from(page, "#save-csv", tmp / "stops.csv")
    fixture = json.loads((tmp / "scenario.json").read_text(encoding="utf8"))
    assert (
        json.loads((tmp / "report.json").read_text(encoding="utf8"))["scenario"]
        == fixture
    )
    with (tmp / "stops.csv").open(encoding="utf-8-sig", newline="") as stream:
        table = list(csv.reader(stream))
    assert len(table) == 20
    assert any(row[2] == "'=2+3" for row in table)
    assert any(row[2] == 'A&B <test> "01"' for row in table)
    page.locator(".marker[data-id='19']").click()
    page.click("#delete")
    assert page.locator(".marker").count() == 18
    page.set_input_files("#file", tmp / "scenario.json")
    expect(page.locator(".marker")).to_have_count(19)
    page.get_by_role("button", name="增加车辆数").click()
    assert page.input_value("#fleet") == "4"
    page.click("#reset")
    assert page.input_value("#fleet") == "3"
    page.set_input_files(
        "#file", {"name": "bad.json", "mimeType": "application/json", "buffer": b"{}"}
    )
    expect(page.locator("#notice")).to_contain_text("场景中需要")
    assert page.locator(".marker").count() == 19
    page.select_option("#scene", "0")
    assert page.locator("#distance").inner_text() == "31.8"
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")


def main():
    with sync_playwright() as p, TemporaryDirectory() as directory:
        browser = (p.webkit if "--webkit" in sys.argv else p.chromium).launch()
        for w, h in [(1440, 900), (1280, 768), (390, 844), (320, 760)]:
            page = browser.new_page(viewport={"width": w, "height": h})
            errors, external = [], []
            page.on("pageerror", lambda error, log=errors: log.append(str(error)))
            page.on(
                "request",
                lambda req, log=external: (
                    log.append(req.url)
                    if req.url.startswith(("http:", "https:"))
                    else None
                ),
            )
            inspect(page, w, Path(directory))
            assert not errors, errors
            assert not external, external
            page.close()
            print(f"passed at {w} x {h}", flush=True)
        browser.close()


if __name__ == "__main__":
    main()
