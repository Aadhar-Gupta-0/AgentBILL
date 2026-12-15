"""Answer a pending approval in the native TrueForge session UI (python3 playwright).
choose(session_url, "Approve once" | "Approve this tool for next 10 minutes" |
       "Approve this tool in this session" | "Deny")"""
from playwright.sync_api import sync_playwright
EXE = '/Users/ishaan/Library/Caches/ms-playwright/chromium_headless_shell-1194/chrome-mac/headless_shell'
def choose(url, option, shot=None, wait_ms=2500, submit=True):
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=EXE)
        s = b.new_page(viewport={"width": 1440, "height": 900})
        s.goto(url)
        try:
            s.wait_for_selector("text=Approve once", timeout=15000)
        except Exception:
            body = s.inner_text("body")[-400:].replace("\n", " | ")
            if shot: s.screenshot(path=shot)
            b.close(); return "NO APPROVAL CONTROL: " + body
        if option == "Approve once":
            s.locator("button", has_text="Approve once").click()
        else:
            box = s.locator("button", has_text="Approve once").bounding_box()
            s.mouse.click(box["x"] + box["width"] + 12, box["y"] + box["height"] / 2)
            s.wait_for_timeout(500)
            s.get_by_text(option, exact=True).last.click()
            if option == "Deny":
                # Deny opens a reason form: nothing is sent until Submit is clicked.
                s.wait_for_timeout(400)
                if shot: s.screenshot(path=shot.replace(".png", "-form.png"))
                if submit: s.locator("button", has_text="Submit").click()
        s.wait_for_timeout(wait_ms)
        if shot: s.screenshot(path=shot)
        tail = s.inner_text("body")[-500:].replace("\n", " | ")
        b.close(); return tail
