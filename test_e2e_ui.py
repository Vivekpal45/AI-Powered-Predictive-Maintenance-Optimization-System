from playwright.sync_api import Page, expect

APP_URL = "http://localhost:5173"

def login_admin(page: Page):
    page.goto(APP_URL)
    page.fill('input[type="email"]', "teamc@factory.com")
    page.fill('input[type="password"]', "Admin@123")
    page.click('button:has-text("Sign In")')
    expect(page.locator("text=AI Predictive Maintenance System")).to_be_visible()

# TC-01: Negative Test - Galat password par login reject hona chahiye
def test_01_invalid_login(page: Page):
    page.goto(APP_URL)
    page.fill('input[type="email"]', "teamc@factory.com")
    page.fill('input[type="password"]', "WrongPassword123")
    page.click('button:has-text("Sign In")')
    expect(page.locator("text=AI Predictive Maintenance System")).not_to_be_visible()

# TC-02: Positive Login & Session Persistence (Refresh ke baad bhi login rahe)
def test_02_valid_login_and_session_persistence(page: Page):
    login_admin(page)
    page.reload()
    expect(page.locator("text=AI Predictive Maintenance System")).to_be_visible()

# TC-03: Normal Telemetry Simulation & ML Healthy Status
def test_03_simulate_normal_condition(page: Page):
    login_admin(page)
    page.click('button:has-text("Simulate Normal")')
    expect(page.locator("text=Healthy").first).to_be_visible()

# TC-04: Faulty Telemetry Simulation & AI RAG SOP Copilot Diagnosis
def test_04_simulate_faulty_and_rag_copilot(page: Page):
    login_admin(page)
    page.click('button:has-text("Simulate Faulty")')
    expect(page.locator("text=AI RAG Diagnosis & SOP Copilot").first).to_be_visible()

# TC-05: Technician Maintenance Log Database Persistence
def test_05_maintenance_log_persistence(page: Page):
    login_admin(page)
    log_note = "E2E Test: Inspected spindle and replaced worn tool"
    log_button = page.get_by_role("button", name="Log", exact=True)
    log_input = log_button.locator("xpath=preceding::input[1]")
    log_input.fill(log_note)
    log_button.click()
    page.reload()
    expect(page.locator(f"text={log_note}").first).to_be_visible()