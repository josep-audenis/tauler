// Seed for the gateway example and integration tests (docker compose up; mongosh).
const shop = db.getSiblingDB("tauler");
const channels = ["web", "store", "partner"];
const orders = [];
for (let i = 0; i < 300; i++) {
  orders.push({
    placedAt: new Date(Date.UTC(2026, i % 12, 1 + (i % 27))),
    channel: channels[i % 3],
    total: NumberDecimal(String(20 + ((i * 37) % 180) + 0.99)),
    items: 1 + (i % 5),
    customer: { country: ["ES", "FR", "DE", "PT"][i % 4] },
  });
}
shop.orders.drop();
shop.orders.insertMany(orders);
