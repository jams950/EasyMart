"""Parallel search correctness: sequential and parallel return identical results."""
import pytest
from sqlalchemy import select

from services.catalog_service import search_engine as se
from services.catalog_service.models import StoreDirectory


@pytest.fixture(scope="module")
def store_ids():
    from shared.db import SessionLocal
    with SessionLocal() as db:
        ids = list(db.scalars(select(StoreDirectory.store_id).where(StoreDirectory.business_status == "approved")
                              .order_by(StoreDirectory.store_id)).all())
    if len(ids) < 4:
        pytest.skip("needs seeded data")
    return ids[:24]


@pytest.mark.parametrize("q", ["rice", "coca cola", "shampo", "hamer", ""])
def test_parallel_equals_sequential(store_ids, q):
    c = se.SearchCriteria(q=q)
    seq = se.run_sequential(store_ids, c)
    par = se.run_parallel(store_ids, c, workers=2)
    assert sorted(h["listing_id"] for h in seq.hits) == sorted(h["listing_id"] for h in par.hits)
    assert par.stores_searched == seq.stores_searched == len(store_ids)
    assert len(set(par.worker_pids)) >= 1


def test_relevance_is_typo_tolerant():
    def score(q, name, brand=""):
        n = " ".join(se.tokenize(q))
        return se.relevance(n, n.split(), name, brand, "", "")
    assert score("coca cola", "Coca-Cola") >= se.MATCH_THRESHOLD
    assert score("cocacola", "Coca-Cola") >= se.MATCH_THRESHOLD
    assert score("shampo", "Shampoo") >= se.MATCH_THRESHOLD
    assert score("hammer", "Claw Hammer") >= se.MATCH_THRESHOLD
    assert score("hammer", "Bath Soap") < se.MATCH_THRESHOLD


def test_sorting():
    hits = [{"price": 3, "score": 1, "listing_id": 1, "updated_at": "a", "available_quantity": 1},
            {"price": 1, "score": 0.8, "listing_id": 2, "updated_at": "b", "available_quantity": 5}]
    assert [h["listing_id"] for h in se.sort_hits(hits, "price_asc")] == [2, 1]
    assert [h["listing_id"] for h in se.sort_hits(hits, "relevance")] == [1, 2]
