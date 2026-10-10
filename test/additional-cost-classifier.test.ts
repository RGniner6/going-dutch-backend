import { classifyAdditionalCosts } from "../src/services/additionalCostClassifier"

const item = { name: "Meal", quantity: 1, price: 10 }

test("marks fees as included when the receipt total equals the item subtotal", () => {
  expect(
    classifyAdditionalCosts([item], 10, [{ amount: 1 }, { amount: 2 }]),
  ).toEqual([false, false])
})

test("identifies the unique combination of fees that explains the total", () => {
  expect(
    classifyAdditionalCosts(
      [item],
      13,
      [{ amount: 1 }, { amount: 2 }, { amount: 4 }],
    ),
  ).toEqual([true, true, false])
})

test("marks fees for review when multiple combinations explain the total", () => {
  expect(
    classifyAdditionalCosts([item], 13, [{ amount: 3 }, { amount: 1 }, { amount: 2 }]),
  ).toEqual([null, null, null])
})

test("marks fees for review when the receipt arithmetic does not match", () => {
  expect(
    classifyAdditionalCosts([item], 12.5, [{ amount: 1 }, { amount: 1 }]),
  ).toEqual([null, null])
})
