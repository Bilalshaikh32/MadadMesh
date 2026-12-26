"""Optional local browser regression, no real donor/network data.

Run the UI in a local dev server, then:
  MADADMESH_UI_ORIGIN=http://127.0.0.1:6287 python tests/donation-public-ui-regression.py
Requires Python Playwright and its installed Chromium, or CHROMIUM_PATH=/path/to/chromium.
"""
import asyncio
import json
import os
import re

from playwright.async_api import async_playwright, expect

BASE = os.environ.get("MADADMESH_UI_ORIGIN", "http://127.0.0.1:6287")
assert re.match(r"^https?://(?:127\.0\.0\.1|localhost):\d+$", BASE), "Use an isolated local UI only."
NETWORKS = [
    {"id": "network-a", "name": "Fixture network A", "impact": {"requests": 0, "verifiedDeliveries": 0, "categories": []}},
    {"id": "network-b", "name": "Fixture network B", "impact": {"requests": 0, "verifiedDeliveries": 0, "categories": []}},
]

async def main():
    first_started = asyncio.Event()
    release_first = asyncio.Event()
    submitted = []
    async with async_playwright() as playwright:
        binary = os.environ.get("CHROMIUM_PATH")
        browser = await playwright.chromium.launch(**({"executable_path": binary} if binary else {}), headless=True, args=["--no-sandbox"])
        page = await browser.new_page(ignore_https_errors=True)
        async def mock_api(route):
            url = route.request.url
            if url.endswith("/api/network/public"):
                await route.fulfill(json={"workspaces":NETWORKS, "paymentProcessing":False})
            elif url.endswith("/donation"):
                body = route.request.post_data_json
                submitted.append((url, body))
                if len(submitted) == 1:
                    first_started.set()
                    await release_first.wait()
                    # Simulate a lost response, potentially after server commit.
                    await route.abort("failed")
                else:
                    await route.fulfill(status=200 if len(submitted)==2 else 201, json={"id":"synthetic-receipt-"+str(len(submitted)),"status":"intent-recorded","amountPkr":sum(x["amountPkr"] for x in body["allocations"]),"paymentProcessing":False,"replayed":len(submitted)==2})
            else:
                await route.fulfill(status=404,json={"error":"Local test fixture only"})
        await page.route("**/api/**",mock_api)
        await page.goto(BASE)
        impact_selector=page.locator("#activity select")
        donation_selector=page.locator("#contribute select")
        await expect(impact_selector).to_be_visible()
        await impact_selector.select_option("network-a")
        await expect(donation_selector).to_have_value("network-a")
        await page.get_by_role("spinbutton",name="PKR amount for Ration packs").fill("100")
        await page.locator("#contribute input[type=email]").fill("local-test@example.test")
        await page.locator("#contribute input[type=checkbox]").check()
        await page.get_by_role("button",name="Submit contribution intention").click()
        await asyncio.wait_for(first_started.wait(),timeout=10)
        await expect(impact_selector).to_be_disabled()
        await expect(donation_selector).to_be_disabled()
        release_first.set()
        await expect(page.get_by_role("button",name="Retry same contribution")).to_be_visible()
        await expect(impact_selector).to_be_disabled()
        await expect(donation_selector).to_be_disabled()
        assert len(submitted)==1
        await page.get_by_role("button",name="Retry same contribution").click()
        await expect(page.get_by_text("Contribution intent recorded for Fixture network A.")).to_be_visible()
        assert len(submitted)==2
        assert submitted[0]==submitted[1], json.dumps(submitted) # identical network, payload and key
        assert submitted[0][0].endswith("/network-a/donation")
        assert re.fullmatch(r"[a-f0-9-]{36}",submitted[0][1]["submissionId"])
        await expect(impact_selector).to_be_enabled()
        await impact_selector.select_option("network-b")
        await expect(page.get_by_text("Contribution intent recorded for Fixture network A.")).to_have_count(0)
        await expect(donation_selector).to_have_value("network-b")
        await page.get_by_role("spinbutton",name="PKR amount for Ration packs").fill("200")
        await page.locator("#contribute input[type=checkbox]").check()
        await page.get_by_role("button",name="Submit contribution intention").click()
        await expect(page.get_by_text("Contribution intent recorded for Fixture network B.")).to_be_visible()
        assert submitted[2][0].endswith("/network-b/donation")
        assert submitted[2][1]["submissionId"]!=submitted[1][1]["submissionId"]
        await browser.close()
    print("PASS: in-flight selectors locked; lost-response retry identical; receipt tied to original network; distinct genuine submission gets new key.")

if __name__ == "__main__":
    asyncio.run(main())
