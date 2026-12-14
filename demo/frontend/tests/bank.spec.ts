import { test, expect } from "@playwright/test";

const base = process.env.DEMO_URL ?? "http://localhost:8783";
test.use({ channel: "chrome" });
test("customer application reaches the analyst and reflects their decision", async ({ browser }) => {
  const customerContext = await browser.newContext({ viewport: { width: 390, height: 844 },
    userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0.0.0" });
  const employeeContext = await browser.newContext();
  const customer = await customerContext.newPage();
  const employee = await employeeContext.newPage();
  for (const context of [customerContext, employeeContext]) {
    await context.route("**/*", route => route.request().url().startsWith(base + "/") ? route.continue() : route.abort());
  }
  try {
    await employee.goto(base + "/#queue");
    await customer.goto(base + "/#apply");
    await customer.getByLabel("Bối cảnh mô phỏng").selectOption("unusual");
    const generate = customer.getByRole("button", { name: "Sinh hồ sơ ngẫu nhiên" });
    const emails = new Set<string>();
    for (let i = 0; i < 4; i++) {
      await generate.click();
      emails.add(await customer.getByLabel("Email", { exact: true }).inputValue());
    }
    expect(emails.size).toBe(4);
    for (let tries = 0; tries < 4 && !(await customer.getByText(/Tên và email ít trùng, số di động/).count()); tries++) {
      await generate.click();
    }
    // Follow the generated alert sample when it is reached; its context is fixture u1.
    await expect(customer.getByText(/Tên và email ít trùng, số di động/)).toBeVisible();
    await customer.getByRole("button", { name: "Tiếp tục" }).click();
    await expect(customer.getByLabel("Tình trạng nhà ở")).toHaveValue("BA");
    await customer.getByRole("button", { name: "Tiếp tục" }).click();
    await customer.getByLabel("Tôi đồng ý gửi hồ sơ trong môi trường mô phỏng").check();
    const submitted = customer.waitForResponse(r => r.url().endsWith("/api/applications") && r.request().method() === "POST");
    await customer.getByRole("button", { name: "Gửi yêu cầu mở tài khoản" }).click();
    const response = await submitted;
    expect(response.status(), await response.text()).toBe(201);
    const receipt = await response.json();
    expect(Object.keys(receipt).sort()).toEqual(["id", "status", "token"]);
    await expect(customer.getByRole("heading", { name: "Đang rà soát" })).toBeVisible();
    const unreadable = await employee.request.get(base + "/api/applications/" + receipt.id + "/status");
    expect(unreadable.status()).toBe(404);
    await employee.getByRole("button", { name: /Hồ sơ trực tuyến cần rà soát/ }).click();
    await employee.getByRole("button", { name: new RegExp(receipt.id) }).click();
    await expect(employee.getByText("Thông tin khách hàng đã khai")).toBeVisible();
    await expect(employee.getByText("Chưa có việc làm", { exact: true })).toBeVisible();
    const detail = await (await employee.request.get(base + "/api/review/case/" + receipt.id + "?threshold=0.95")).json();
    const direct = await (await employee.request.post(base + "/api/predict", { data: { records: [detail.record] } })).json();
    expect(Object.keys(detail.origins)).toHaveLength(30);
    expect(detail.label).toBeNull();
    expect(detail.probability).toBe(direct.results[0].probability);
    expect(JSON.stringify(detail)).not.toContain("mz79@hopthu.example");
    expect(detail.origins.phone_mobile_valid).toContain("kịch bản mẫu");
    await employee.getByRole("button", { name: /Yêu cầu xác minh/ }).click();
    await expect(customer.getByRole("heading", { name: "Cần xác minh thêm" })).toBeVisible();
    await customer.reload();
    await expect(customer.getByRole("heading", { name: "Cần xác minh thêm" })).toBeVisible();
  } finally {
    await customerContext.close();
    await employeeContext.close();
  }
});

test("dashboard aggregates all Base and applies combined filters", async ({ page }) => {
  const errors: string[] = [];
  await page.route("**/*", route => route.request().url().startsWith(base + "/") ? route.continue() : route.abort());
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(base + "/#overview");
  await expect(page.getByText("1.000.000", { exact: true })).toBeVisible();
  await expect(page.getByText("11.029", { exact: true })).toBeVisible();
  await page.getByLabel("Từ tháng").selectOption("7");
  await expect(page.getByText("96.843", { exact: true })).toBeVisible();
  await page.getByLabel("Kênh đăng ký").selectOption("INTERNET");
  await page.getByLabel("Hệ điều hành").selectOption("windows");
  const analytics = await (await page.request.get(base + "/api/dashboard/analytics")).json();
  const matching = analytics.groups.filter(([m, c, os]) => m === 7 && c === "INTERNET" && os === "windows");
  const n = matching.reduce((sum, row) => sum + row[4], 0);
  await expect(page.getByLabel("Chỉ số theo bộ lọc").getByText(n.toLocaleString("vi-VN"), { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Phân bố dữ liệu" }).click();
  await page.getByLabel("Thuộc tính phân bố").selectOption("proposed_credit_limit");
  await page.getByRole("button", { name: "Đặt lại" }).click();
  await expect(page.getByText("1.000.000", { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});


test("review queue filters submitted time and keeps other filters", async ({ page }) => {
  const response = await page.request.get(base + "/api/review/queue");
  const queue = await response.json();
  const example = queue.cases.find(c => c.source === "INTERNET" && !c.decision);
  expect(example).toBeDefined();
  const hour = Number(example.submitted_at.slice(0, 2));
  await page.goto(base + "/#queue");
  await page.getByLabel("Nguồn hồ sơ").selectOption("baf");
  await page.getByPlaceholder("Tìm mã hồ sơ, ví dụ HS-7000123").fill(example.id);
  const row = page.getByRole("button", { name: new RegExp(example.id) });
  const filter = page.getByLabel("Khung giờ nộp");
  await filter.selectOption(String(Math.floor(hour / 6)));
  await expect(row).toBeVisible();
  await filter.selectOption(String((Math.floor(hour / 6) + 1) % 4));
  await expect(row).toHaveCount(0);
  await filter.selectOption("custom");
  await page.getByLabel("Từ giờ", { exact: true }).fill(example.submitted_at);
  await page.getByLabel("Đến giờ", { exact: true }).fill(
    String((hour + 1) % 24).padStart(2, "0") + ":00",
  );
  await expect(row).toBeVisible();
  await expect(page.getByRole("heading", { name: "Vì sao mô hình báo hồ sơ này?" })).toBeVisible();
});

test("new online submissions below threshold appear first and match recent filters", async ({ page }) => {
  const submitted = await page.request.post(base + "/api/applications", { data: {
    scenario: "standard", name: "Nguyễn Minh An", birth: "1990-05-12", email: "nguyenminhan@gmail.com",
    phone: "0900000000", province: "TP. Hồ Chí Minh", address: "12 Đường Minh Họa",
    income: 15000000, employment: "CA", housing: "BB", residence: "2020-06-01",
    bank_months: 24, opened_at: new Date().toISOString(), consent: true,
  } });
  expect(submitted.status()).toBe(201);
  const receipt = await submitted.json();
  expect(receipt.status).toBe("received");
  await page.goto(base + "/#queue");
  const row = page.getByRole("button", { name: new RegExp(receipt.id) });
  await expect(page.locator("button[data-id]").first()).toHaveAttribute("data-id", receipt.id);
  await expect(row).toContainText("Dưới ngưỡng");
  await expect(page.getByRole("heading", { name: receipt.id })).toBeVisible();
  const hours = page.getByLabel("Khung giờ nộp");
  await hours.selectOption("last10");
  await expect(row).toBeVisible();
  await page.getByRole("button", { name: /^Chờ xử lý/ }).click();
  await expect(row).toHaveCount(0);
  await page.getByRole("button", { name: /^Dưới ngưỡng/ }).click();
  await hours.selectOption("last60");
  await expect(row).toBeVisible();
});
