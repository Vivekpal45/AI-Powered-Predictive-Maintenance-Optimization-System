from playwright.sync_api import Page, expect

def test_full_dashboard_e2e(page: Page):
    # 1. Open React frontend
    page.goto("http://localhost:5173")

    # 2. Log in with demo credentials
    page.fill('input[type="email"]', "teamc@factory.com")
    page.fill('input[type="password"]', "Admin@123")
    page.click('button:has-text("Sign In")')

    # 3. Verify dashboard loads
    expect(page.locator("text=AI Predictive Maintenance System")).to_be_visible()

    # 4. Trigger faulty sensor simulation and verify UI response
    page.click('button:has-text("Simulate Faulty")')
    expect(page.locator("text=AI RAG Diagnosis & SOP Copilot")).to_be_visible()