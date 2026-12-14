import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const url = process.env.DEMO_URL ?? "http://localhost:8767";
const out = resolve(process.env.DEMO_OUTPUT ?? "../../../tmp/ds317-demo");
await mkdir(out, { recursive: true });
const started = Date.now();
const browser = await chromium.launch({ channel: "chrome" });
const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, recordVideo: { dir: out, size: { width: 1366, height: 768 } } });
const page = await context.newPage();
const video = page.video();
async function show(hash, text, name) {
  await page.goto(url + "/#" + hash);
  await page.getByRole("heading", { name: text, exact: true }).first().waitFor();
  await page.screenshot({ path: resolve(out, name + ".png") });
  await page.waitForTimeout(2200);
}
try {
  await show("overview", "Tổng quan hệ thống", "01-tong-quan");
  await show("data", "Phân tích dữ liệu", "02-eda");
  await show("score", "Vì sao mô hình cho điểm này?", "03-cham-ho-so");
  await page.getByRole("button", { name: "Tải lên CSV" }).click();
  await page.locator("input[type=file]").setInputFiles("../data/samples/ho-so-mau.csv");
  await page.getByRole("button", { name: "Chấm tệp CSV" }).click();
  await page.getByText("Danh sách ưu tiên rà soát").waitFor();
  await page.screenshot({ path: resolve(out, "04-cham-csv.png") });
  await page.waitForTimeout(2500);
  await page.getByRole("button", { name: "Chuyển cảnh báo vào hàng đợi" }).click();
  await page.getByText(/Đã chuyển [1-9]/).waitFor();
  await show("queue", "Hàng đợi rà soát", "05-ra-soat");
  await page.getByLabel("Nguồn hồ sơ").selectOption("CSV");
  await page.getByPlaceholder("Ghi chú cho hồ sơ (không bắt buộc)").fill("Hồ sơ mô phỏng cần xác minh thêm.");
  await page.getByRole("button", { name: "Yêu cầu xác minh", exact: false }).first().click();
  await show("history", "Lịch sử xử lý", "05b-lich-su");
  await show("threshold", "Mô phỏng ngưỡng cảnh báo", "06-nguong");
  await page.getByRole("slider").press("End");
  await page.waitForTimeout(3000);
  await show("evaluation", "Đánh giá mô hình", "07-danh-gia");
  await show("experiments", "Kết quả thực nghiệm", "08-thuc-nghiem");
  await page.goto(url + "/#operations");
  await page.getByText("Giám sát hồi cứu", { exact: true }).waitFor();
  await page.getByText("Giám sát hồi cứu", { exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: resolve(out, "09-giam-sat.png") });
  await page.waitForTimeout(2200);
  await show("reports", "Báo cáo và xuất dữ liệu", "10-xuat-bao-cao");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Xuất CSV", exact: true }).click();
  await (await download).saveAs(resolve(out, "ket-qua-demo.csv"));
  console.log("Demo seconds:", (Date.now() - started) / 1000);
} finally {
  await context.close();
  await video.saveAs(resolve(out, "ds317-demo.webm"));
  await video.delete();
  await browser.close();
}
