"""Payment status rules (services/order_service/logic.py). Pure unit tests: no database, no services."""
from decimal import Decimal
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from services.order_service import logic


class FakeDB:
    def __init__(self):
        self.added = []

    def add(self, obj):
        self.added.append(obj)


def order(method="simulated_gcash", status="awaiting_payment", reference=None, amount="250.00", total="250.00"):
    pay = SimpleNamespace(id=1, method=method, status=status, reference=reference, amount=Decimal(amount))
    return SimpleNamespace(id=10, total=Decimal(total), payment=pay)


def change(o, new, role, actor=7):
    db = FakeDB()
    logic.set_payment_status(db, o, new, actor, role, "test")
    return db


# --- nothing becomes paid without the store's check --------------------------------------------------------------

def test_unpaid_gcash_cannot_become_paid():
    o = order(status="awaiting_payment")          # chosen GCash, no reference sent
    with pytest.raises(HTTPException) as e:
        change(o, "paid", "owner")
    assert e.value.status_code == 409 and o.payment.status == "awaiting_payment"


def test_customer_cannot_mark_paid():
    o = order(status="pending_verification", reference="1234567890")
    with pytest.raises(HTTPException) as e:
        change(o, "paid", "customer")
    assert e.value.status_code == 403 and o.payment.status == "pending_verification"


def test_admin_cannot_mark_paid():
    o = order(status="pending_verification", reference="1234567890")
    with pytest.raises(HTTPException) as e:
        change(o, "paid", "admin")
    assert e.value.status_code == 403


def test_store_verified_reference_becomes_paid_and_is_recorded():
    o = order(status="pending_verification", reference="1234567890")
    db = change(o, "paid", "employee")
    assert o.payment.status == "paid"
    [ev] = db.added
    assert (ev.from_status, ev.to_status, ev.actor_role, ev.reference, ev.amount) == (
        "pending_verification", "paid", "employee", "1234567890", Decimal("250.00"))


def test_rejected_bank_payment_cannot_jump_to_paid():
    o = order(method="bank_transfer", status="payment_rejected", reference="BT-9")
    with pytest.raises(HTTPException):
        change(o, "paid", "owner")
    assert o.payment.status == "payment_rejected"


def test_paid_needs_matching_amount():
    o = order(status="pending_verification", reference="1234567890", amount="200.00", total="250.00")
    with pytest.raises(HTTPException) as e:
        change(o, "paid", "owner")
    assert "does not match" in e.value.detail and o.payment.status == "pending_verification"


def test_paid_needs_a_reference_for_non_cash():
    o = order(status="pending_verification", reference=None)
    with pytest.raises(HTTPException):
        change(o, "paid", "owner")


# --- cash on delivery --------------------------------------------------------------------------------------------

def test_cash_stays_unpaid_until_store_collects():
    o = order(method="cash", status="unpaid")
    with pytest.raises(HTTPException):
        change(o, "paid", "customer")        # e.g. customer pressing "Order received"
    assert o.payment.status == "unpaid"
    change(o, "paid", "owner")
    assert o.payment.status == "paid"


# --- final states stay final ---------------------------------------------------------------------------------------

@pytest.mark.parametrize("final", ["void", "expired", "refund_pending", "refunded_simulated"])
@pytest.mark.parametrize("target", ["paid", "pending_verification", "awaiting_payment", "unpaid"])
def test_final_states_cannot_change(final, target):
    o = order(status=final, reference="1234567890")
    with pytest.raises(HTTPException):
        change(o, target, "owner")
    assert o.payment.status == final


def test_paid_cannot_go_back_to_pending():
    o = order(status="paid", reference="1234567890")
    with pytest.raises(HTTPException):
        change(o, "pending_verification", "customer")
    assert o.payment.status == "paid"


def test_only_the_system_voids_or_expires():
    o = order(status="awaiting_payment")
    with pytest.raises(HTTPException) as e:
        change(o, "void", "owner")
    assert e.value.status_code == 403


# --- closing an order ------------------------------------------------------------------------------------------------

@pytest.mark.parametrize("start,expired,end", [
    ("awaiting_payment", False, "void"), ("pending_verification", False, "void"), ("payment_rejected", False, "void"),
    ("unpaid", False, "void"), ("awaiting_payment", True, "expired"), ("pending_verification", True, "expired"),
    ("paid", False, "refund_pending"), ("paid", True, "refund_pending"), ("simulated_paid", False, "refunded_simulated"),
])
def test_close_payment(start, expired, end):
    o = order(status=start, reference="1234567890")
    db = FakeDB()
    logic.close_payment(db, o, "order ended", expired=expired)
    assert o.payment.status == end
    assert db.added[0].actor_role == "system"


def test_close_payment_leaves_final_state_alone():
    o = order(status="void")
    db = FakeDB()
    logic.close_payment(db, o, "again")
    assert o.payment.status == "void" and db.added == []


# --- misc ----------------------------------------------------------------------------------------------------------

def test_placeholder_sample_status_is_not_verified():
    assert "simulated_paid" not in logic.PAID and logic.PAID == {"paid"}


def test_reference_key_ignores_spaces_and_case():
    assert logic.reference_key(" 1234 567 abc ") == logic.reference_key("1234567ABC")
    assert logic.normalize_reference("   ") is None
