"""Turn an online account application into the model's 30 BAF fields.

Only fields that a real onboarding form or web server can observe are taken from
the application. BAF anonymises everything else (income decile, employment and
housing codes, velocity counters, credit score, ...), so those come from a real
month-7 application used as the background profile. Every field records where its
value came from, and the review screen shows that.
"""

from __future__ import annotations

import re
import unicodedata
from datetime import date, datetime, timezone
from difflib import SequenceMatcher
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, Field

FREE_EMAIL = {"gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com", "yahoo.com",
              "yahoo.com.vn", "icloud.com", "proton.me", "protonmail.com", "aol.com"}
ORIGIN_ENTERED = "Khách hàng khai"
ORIGIN_DERIVED = "Tính từ thông tin khách khai"
ORIGIN_SYSTEM = "Hệ thống ghi nhận"
ORIGIN_BASE = "Hồ sơ nền BAF tháng 7"


class Application(BaseModel):
    profile: Literal["typical", "unusual"] = "typical"
    name: str = Field(min_length=2, max_length=120)
    birth: date
    email: str = Field(max_length=254)
    phone: str = Field(max_length=20)
    address: str = Field(min_length=4, max_length=240)
    residence: date
    bank_months: int | None = Field(default=None, ge=0, le=1200)
    keep_alive: bool = False
    opened_at: datetime
    consent: Literal[True]


def _letters(text: str) -> str:
    text = unicodedata.normalize("NFKD", text.casefold().replace("đ", "d"))
    return "".join(c for c in text if c.isascii() and c.isalnum())


def device_os(user_agent: str) -> str:
    # BAF's own buckets: windows, macintosh, linux, x11, other (phones fall into "other").
    agent = user_agent.lower()
    if "android" in agent or "iphone" in agent or "ipad" in agent:
        return "other"
    for pattern, value in (("windows", "windows"), ("macintosh|mac os", "macintosh"),
                           ("x11", "x11"), ("linux", "linux")):
        if re.search(pattern, agent):
            return value
    return "other"


def _months_between(start: date, end: date) -> int:
    return (end.year - start.year) * 12 + end.month - start.month


def convert(form: Application, base: dict, schema: dict, user_agent: str, now: datetime):
    today = now.date()
    age = today.year - form.birth.year - ((today.month, today.day) < (form.birth.month, form.birth.day))
    email = form.email.strip().lower()
    phone = re.sub(r"[\s().-]", "", form.phone)
    if not 18 <= age <= 99:
        raise HTTPException(422, "Người mở tài khoản phải từ 18 đến 99 tuổi.")
    if not re.fullmatch(r"[^@\s]+@(?:[a-z0-9-]+\.)+[a-z]{2,}", email):
        raise HTTPException(422, "Email chưa đúng định dạng.")
    if not re.fullmatch(r"(?:0|\+84)\d{9,10}", phone):
        raise HTTPException(422, "Số điện thoại chưa đúng định dạng Việt Nam.")
    if form.residence > today or form.residence < form.birth:
        raise HTTPException(422, "Thời điểm bắt đầu ở địa chỉ hiện tại không hợp lệ.")
    if form.opened_at.tzinfo is None:
        raise HTTPException(422, "Thiếu múi giờ của thời điểm mở đơn.")
    minutes = (now - form.opened_at).total_seconds() / 60
    if not -1 <= minutes <= 24 * 60:
        raise HTTPException(422, "Phiên đăng ký đã hết hạn. Hãy mở lại đơn.")

    def cap(field, value):
        return min(max(value, schema[field]["min"]), schema[field]["max"])

    entered = {
        # BAF stores age in decades (10, 20, ..., 90): 20 means 20-29 years old.
        "customer_age": min(age // 10 * 10, 90),
        "current_address_months_count": cap("current_address_months_count",
                                            _months_between(form.residence, today)),
        "bank_months_count": -1 if form.bank_months is None else cap("bank_months_count", form.bank_months),
    }
    derived = {
        "name_email_similarity": SequenceMatcher(None, _letters(form.name),
                                                 _letters(email.split("@")[0])).ratio(),
        "email_is_free": int(email.rsplit("@", 1)[1] in FREE_EMAIL),
        "phone_mobile_valid": int(bool(re.fullmatch(r"(?:0|\+84)[35789]\d{8}", phone))),
    }
    system = {
        "source": "INTERNET",
        "device_os": device_os(user_agent),
        "session_length_in_minutes": cap("session_length_in_minutes", max(minutes, 0.0)),
        "keep_alive_session": int(form.keep_alive),
    }
    record = dict(base)
    origins = dict.fromkeys(record, ORIGIN_BASE)
    for values, origin in ((entered, ORIGIN_ENTERED), (derived, ORIGIN_DERIVED), (system, ORIGIN_SYSTEM)):
        record.update(values)
        origins.update(dict.fromkeys(values, origin))
    registration = {
        "Họ tên": " ".join(part[0] + "•••" for part in form.name.split()),
        "Email": email[0] + "•••@" + email.rsplit("@", 1)[1],
        "Điện thoại": "•••••" + phone[-3:],
        "Tuổi": str(age),
    }
    return record, origins, registration
