import { expect, test } from "@playwright/test";

const base = process.env.DEMO_URL ?? "http://localhost:8771";
test.use({ channel: "chrome" });

for (const viewport of [{ width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
  test(`Giao diện ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.route("**/*", route => route.request().url().startsWith(base + "/") ? route.continue() : route.abort());
    await page.goto(base);
    await expect(page.getByRole("heading", { name: "Tổng quan hệ thống" })).toBeVisible();
    const baseStats = page.getByLabel("Chỉ số theo bộ lọc");
    await expect(baseStats.getByText("1.000.000", { exact: true })).toBeVisible();
    await expect(baseStats.getByText("11.029", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Tỷ lệ gian lận theo tháng và nhóm" })).toBeVisible();
    await page.getByLabel("Từ tháng").selectOption("7");
    await expect(baseStats.getByText("96.843", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Đánh giá mô hình" }).click();
    await expect(page.getByText("96.843 · 1.428 gian lận (1,47%)", { exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Đối chiếu chỉ số demo với bảng báo cáo" })).toHaveCount(0);
    await page.getByRole("link", { name: "Chấm điểm kỹ thuật và CSV", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Vì sao mô hình cho điểm này?" })).toBeVisible();
    await expect(page.getByRole("option", { name: "Mã BA", exact: true })).toHaveAttribute("value", "BA");
    await expect(page.getByRole("option", { name: "Trình duyệt", exact: true })).toHaveAttribute("value", "INTERNET");
    await page.getByRole("button", { name: "Tải lên CSV" }).click();
    await page.locator("input[type=file]").setInputFiles("../data/samples/ho-so-mau.csv");
    await page.getByRole("button", { name: "Chấm tệp CSV" }).click();
    await expect(page.getByText("Danh sách ưu tiên rà soát")).toBeVisible();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Xuất CSV" }).click();
    expect((await download).suggestedFilename()).toBe("ket_qua_cham_diem.csv");
    await page.getByRole("link", { name: "Mô phỏng ngưỡng" }).click();
    await page.getByRole("slider").press("End");
    await expect(page.getByText("Ngưỡng này giữ nhầm quá nhiều khách hàng thật")).toBeVisible();
  });
}

for (const width of [1440, 1024, 820, 768, 390]) {
  test(`Dashboard and navigation fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(base);
    await expect(page.getByText("1.000.000", { exact: true })).toBeVisible();
    for (const name of ["Theo thời gian", "Theo nhóm hồ sơ", "Phân bố dữ liệu"]) {
      await page.getByRole("button", { name }).click();
      await expect(page.locator("[_echarts_instance_] svg").first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    if (width <= 900) {
      const menu = page.getByRole("button", { name: "Mở điều hướng" });
      await expect(menu).toHaveAttribute("aria-expanded", "false");
      await menu.click();
      await page.getByRole("link", { name: "Hàng đợi rà soát" }).click();
      await expect(menu).toHaveAttribute("aria-expanded", "false");
    } else {
      await page.getByRole("link", { name: "Hàng đợi rà soát" }).click();
    }
    await expect(page.getByLabel("Khung giờ nộp")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    expect(errors).toEqual([]);
  });
}
