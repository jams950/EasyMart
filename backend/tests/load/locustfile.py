"""Test 2 - Concurrent customer requests (Locust).

Through nginx (docker compose):   locust -f locustfile.py --host http://localhost:8080
Directly against local services:   STOCKSYNC_DIRECT=1 locust -f locustfile.py --host http://localhost

Customers browse, search (multi-store parallel search), open product pages and add
items to their cart. Checkout is excluded so repeated runs don't drain demo stock."""
import os
import random

from locust import HttpUser, between, task

DIRECT = os.getenv("STOCKSYNC_DIRECT") == "1"
PORTS = {"identity": 8001, "catalog": 8002, "inventory": 8003, "orders": 8004, "analytics": 8005}
QUERIES = ["rice", "coca cola", "coffee", "shampoo", "hammer", "notebook", "eggs", "sardines", "paint", "milk",
           "cooking oil", "slippers", "toothpaste", "corned beef", "chips"]
CUSTOMERS = ["juan", "maria", "jose", "ana", "miguel", "sofia", "carlo", "isabel", "rafael", "patricia", "daniel", "kristine"]


def url(path: str) -> str:
    if not DIRECT:
        return path
    svc = path.split("/")[2]
    return f"http://localhost:{PORTS[svc]}{path}"


class Customer(HttpUser):
    wait_time = between(0.5, 2.0)

    def on_start(self):
        email = f"{random.choice(CUSTOMERS)}@example.com"
        r = self.client.post(url("/api/identity/auth/login"), json={"email": email, "password": "Demo@1234"},
                             name="POST /auth/login")
        self.headers = {"Authorization": f"Bearer {r.json()['access_token']}"} if r.ok else {}
        self.listing_ids: list[int] = []

    @task(6)
    def search(self):
        params = {"q": random.choice(QUERIES)}
        if random.random() < 0.3:
            params["sort"] = random.choice(["price_asc", "price_desc"])
        r = self.client.get(url("/api/catalog/search"), params=params, name="GET /catalog/search")
        if r.ok:
            self.listing_ids = [i["listing_id"] for i in r.json()["items"][:10]] or self.listing_ids

    @task(3)
    def product_detail(self):
        if self.listing_ids:
            self.client.get(url(f"/api/catalog/listings/{random.choice(self.listing_ids)}"), name="GET /catalog/listings/:id")

    @task(2)
    def browse(self):
        self.client.get(url("/api/catalog/categories/summary"), name="GET /catalog/categories/summary")
        self.client.get(url("/api/identity/stores"), name="GET /identity/stores")

    @task(1)
    def add_to_cart(self):
        if self.listing_ids and self.headers:
            self.client.post(url("/api/orders/cart/items"), headers=self.headers,
                             json={"store_product_id": random.choice(self.listing_ids), "quantity": 1},
                             name="POST /orders/cart/items")

    @task(1)
    def my_orders(self):
        if self.headers:
            self.client.get(url("/api/orders/orders/mine"), headers=self.headers, name="GET /orders/mine")
