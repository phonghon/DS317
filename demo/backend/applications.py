"""Convert a demo application into the existing BAF V1 input contract."""
import json
import re
import unicodedata
from bisect import bisect_right
from datetime import date, datetime, timezone
from difflib import SequenceMatcher
from pathlib import Path
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, Field

OPTIONS = json.loads(Path(__file__).with_name("application_options.json").read_text(encoding="utf-8"))
SAMPLES_BY_SCENARIO = json.loads(Path(__file__).with_name("application_samples.json").read_text(encoding="utf-8"))
FREE_EMAIL = {"gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com",
              "yahoo.com", "yahoo.com.vn", "icloud.com", "proton.me", "protonmail.com", "aol.com"}


class Application(BaseModel):
    scenario: Literal["standard", "attention", "unusual"] = "standard"
    sample_id: str | None = Field(default=None, max_length=12)
    name: str = Field(min_length=2, max_length=120)
    birth: date
    email: str = Field(max_length=254)
    phone: str = Field(max_length=30)
    province: str = Field(min_length=2, max_length=100)
    address: str = Field(min_length=4, max_length=240)
    employment: str
    housing: str
    income: int = Field(ge=0, le=1_000_000_000)
    residence: date
    bank_months: int | None = Field(default=None, ge=0, le=1200)
    opened_at: datetime
    keep_alive: bool = False
    consent: Literal[True]


def normalize(value):
    text = unicodedata.normalize("NFKD", value.casefold().replace("đ", "d"))
    return "".join(c for c in text if c.isascii() and c.isalpha())


def os_from_agent(agent):
    for pattern, value in (("android", "linux"), ("iphone|ipad|ipod", "other"),
                           ("windows", "windows"), ("macintosh|mac os", "macintosh"),
                           ("x11.*linux|linux", "linux"), ("x11", "x11")):
        if re.search(pattern, agent.lower()):
            return value
    return "other"


def convert(form, baseline, agent, now=None):
    now = now or datetime.now(timezone.utc)
    today = now.date()
    age = today.year - form.birth.year - ((today.month, today.day) < (form.birth.month, form.birth.day))
    months = (today.year - form.residence.year) * 12 + today.month - form.residence.month
    email = form.email.strip().lower()
    sample = next((item for item in SAMPLES_BY_SCENARIO[form.scenario] if item["id"] == form.sample_id), None)
    if form.sample_id and sample is None:
        raise HTTPException(422, "Mẫu hồ sơ không thuộc bối cảnh đã chọn.")
    phone = re.sub(r"[ ().-]", "", form.phone)
    synthetic_phone = bool(sample and form.phone == "DEMO-" + sample["id"].upper())
    if not 18 <= age <= 99:
        raise HTTPException(422, "Ngày sinh phải tương ứng độ tuổi từ 18 đến 99.")
    if form.residence > today or today.year - form.residence.year > age:
        raise HTTPException(422, "Thời điểm bắt đầu cư trú không hợp lệ.")
    if not re.fullmatch(r"[^@\s]+@(?:[a-z0-9-]+\.)+[a-z]{2,}", email):
        raise HTTPException(422, "Email chưa đúng định dạng.")
    if not synthetic_phone and not re.fullmatch(r"(?:0|\+84)[1-9]\d{8,9}", phone):
        raise HTTPException(422, "Số điện thoại chưa đúng định dạng Việt Nam.")
    if not normalize(form.name) or len(form.province.strip()) < 2 or len(form.address.strip()) < 4:
        raise HTTPException(422, "Hãy kiểm tra lại họ tên và địa chỉ.")
    if form.employment not in OPTIONS["employment"] or form.housing not in OPTIONS["housing"]:
        raise HTTPException(422, "Tình trạng việc làm hoặc nhà ở không hợp lệ.")
    if form.opened_at.tzinfo is None:
        raise HTTPException(422, "Thời điểm mở đơn cần có múi giờ.")
    minutes = (now - form.opened_at).total_seconds() / 60
    if not -1 <= minutes <= 24 * 60:
        raise HTTPException(422, "Phiên đăng ký đã hết hạn. Hãy mở lại đơn.")

    entered = {"customer_age": max(10, round(age / 10) * 10),
               "current_address_months_count": min(months, 425),
               "bank_months_count": -1 if form.bank_months is None else min(form.bank_months, 32)}
    automatic = {"device_os": os_from_agent(agent), "source": "INTERNET",
                 "session_length_in_minutes": min(max(minutes, 0), 85.58),
                 "days_since_request": max(minutes, 0) / 1440,
                 "keep_alive_session": int(form.keep_alive)}
    estimated = {"income": (1 + bisect_right(OPTIONS["income_limits"], form.income)) / 10,
                 "name_email_similarity": SequenceMatcher(None, normalize(form.name),
                                                          normalize(email.split("@")[0])).ratio(),
                 "email_is_free": int(email.rsplit("@", 1)[1] in FREE_EMAIL or
                                      (bool(sample) and email.endswith("@hopthu.example")))}
    simulated = {"employment_status": form.employment, "housing_status": form.housing}
    record = baseline.copy()
    origins = dict.fromkeys(record, "Mô phỏng · BAF")
    for values, origin in ((entered, "Khách hàng"), (automatic, "Tự động"),
                           (estimated, "Ước tính"), (simulated, "Mô phỏng · bảng quy đổi")):
        record.update(values)
        origins.update(dict.fromkeys(values, origin))
    if sample:
        # Apply only the internal signals declared by this synthetic fixture.
        record.update(sample["signals"])
        origins.update(dict.fromkeys(sample["signals"], "Mô phỏng · kịch bản mẫu"))
    masked = {"Họ tên": " ".join(part[0] + "•••" for part in form.name.split()),
              "Email": email[0] + "•••@•••", "Điện thoại": "Số giả lập" if synthetic_phone else "••••••" + phone[-2:],
              "Địa chỉ": "Đã che", "Nhóm tuổi": str(entered["customer_age"]),
              "Việc làm": OPTIONS["employment"][form.employment],
              "Nhà ở": OPTIONS["housing"][form.housing]}
    if sample:
        masked["Kịch bản mẫu"] = sample["label"]
    return record, origins, masked
