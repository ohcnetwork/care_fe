import { faker } from "@faker-js/faker";
import { expect, test, type Request } from "@playwright/test";
import { createStockRequest, SEEDED_MEDICINES } from "tests/helper/inventory";
import { getApiHeaders, getApiUrl } from "tests/helper/utils";
import { getFacilityId } from "tests/support/facilityId";

test.use({ storageState: "tests/.auth/user.json" });

test("an internal stock request shows requested quantities without retired API failures", async ({
  page,
  request,
}) => {
  const facilityId = getFacilityId();
  const headers = getApiHeaders();
  const api = getApiUrl();
  const locationsResponse = await request.get(
    `${api}/api/v1/facility/${facilityId}/location/?mode=kind&limit=100`,
    { headers },
  );
  expect(locationsResponse.ok()).toBe(true);
  const locations = (await locationsResponse.json()) as {
    results: { id: string; name: string }[];
  };
  expect(locations.results.length).toBeGreaterThan(1);
  const origin = locations.results[0];
  const destination = locations.results[1];
  // Filtered to the seeded Paracetamol: other specs' products push it past
  // the first page of the facility's products.
  const productsResponse = await request.get(
    `${api}/api/v1/facility/${facilityId}/product/?product_knowledge=i-paracetamol&limit=100`,
    { headers },
  );
  expect(productsResponse.ok()).toBe(true);
  const products = (await productsResponse.json()) as {
    results: { product_knowledge: { id: string; name: string } }[];
  };
  const product = products.results.find((item) =>
    SEEDED_MEDICINES.paracetamol.name.test(item.product_knowledge.name),
  )!.product_knowledge;
  expect(product).toBeDefined();
  const order = await createStockRequest({
    name: `Stock review ${faker.string.alphanumeric(8)}`,
    origin: origin.id,
    destination: destination.id,
    items: [{ productKnowledgeId: product.id, quantity: 5 }],
  });
  // Delivery reads the page starts; their responses are checked below.
  const deliveryReads: Request[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "GET" &&
      request.url().includes("/api/v1/supply_delivery/")
    )
      deliveryReads.push(request);
  });
  await page.goto(
    `/facility/${facilityId}/locations/${destination.id}/inventory/internal/receive/orders/${order.id}`,
  );
  await expect(
    page.getByRole("heading", { name: order.name, exact: true }),
  ).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: product.name });
  await expect(row).toContainText("5");
  await expect(row).toContainText("Active");
  // Let the requested-items read settle before checking the background reads.
  await expect(
    page.getByRole("combobox").filter({ hasText: "Add Item" }),
  ).toBeVisible();
  // Any delivery read starts with the page's other reads, which have rendered
  // by now; wait for each to finish before checking for failures.
  const failedReads = (
    await Promise.all(deliveryReads.map((request) => request.response()))
  ).flatMap((response) =>
    response && response.status() >= 400 ? [response.status()] : [],
  );
  expect(
    failedReads,
    "Stock requests must not request retired delivery history",
  ).toEqual([]);
  await page.reload();
  await expect(
    page.getByRole("row").filter({ hasText: product.name }),
  ).toContainText("5");
});
