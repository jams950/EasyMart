import pytest
from fastapi import HTTPException

from services.catalog_service.importer import validate_rows
from services.order_service import logic as order_logic
from shared.security import Principal, create_access_token, decode_token, hash_password, verify_password


def test_password_hashing():
    h = hash_password("Secret123")
    assert h != "Secret123" and verify_password("Secret123", h) and not verify_password("nope", h)


def test_token_roundtrip_and_tamper():
    p = Principal(user_id=5, role="owner", business_id=3, store_ids=[7], plan="growth")
    t = create_access_token(p)
    assert decode_token(t).business_id == 3
    with pytest.raises(HTTPException):
        decode_token(t[:-2] + ("A" if t[-1] != "A" else "B") + t[-1])


def test_store_access_rules():
    owner = Principal(user_id=1, role="owner", business_id=3, store_ids=[7])
    emp = Principal(user_id=2, role="employee", business_id=3, store_ids=[7])
    assert owner.can_access_store(8, business_id=3)          # any store of own business
    assert not owner.can_access_store(9, business_id=4)      # other business
    assert emp.can_access_store(7) and not emp.can_access_store(8, business_id=3)
    assert not Principal(user_id=3, role="customer").can_access_store(7, 3)


def test_order_transitions():
    t = order_logic.TRANSITIONS
    assert "completed" not in t["pending"]
    assert "confirmed" in t["pending"] and "rejected" in t["pending"]
    assert "completed" not in t  # terminal


def test_import_validation_sequential_and_parallel_agree():
    cats = {"beverages": 1}
    rows = [{"name": f"Item {i}", "category": "Beverages", "sku": f"SKU-{i}", "price": "10.5", "stock": "4"} for i in range(300)]
    rows[5]["price"] = "abc"
    rows[9]["sku"] = "SKU-1"  # duplicate
    rows[11]["category"] = "Nope"
    seq, m1 = validate_rows(rows, cats, workers=1)
    par, m2 = validate_rows(rows, cats, workers=3)
    assert m1["mode"] == "sequential" and m2["mode"] == "parallel"
    assert [r["ok"] for r in seq] == [r["ok"] for r in par]
    assert sum(not r["ok"] for r in par) == 3
