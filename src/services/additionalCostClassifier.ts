type ItemAmount = { price: number; quantity: number }
type CostAmount = { amount: number }

const CENT_TOLERANCE = 1
const MAX_COSTS_TO_INFER = 16

const toCents = (amount: number): number => Math.round(amount * 100)

export function classifyAdditionalCosts(
  items: readonly ItemAmount[],
  totalPrice: number,
  costs: readonly CostAmount[],
): (boolean | null)[] {
  if (costs.length === 0) return []
  if (costs.length > MAX_COSTS_TO_INFER) return costs.map(() => null)

  const itemSubtotal = items.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0,
  )
  const amountToExplain = toCents(totalPrice) - toCents(itemSubtotal)
  const costAmounts = costs.map((cost) => toCents(cost.amount))
  const canBeAdditional = costs.map(() => false)
  const canBeIncluded = costs.map(() => false)
  let hasMatchingCombination = false

  const search = (index: number, sum: number, selected: boolean[]) => {
    if (index === costs.length) {
      if (Math.abs(sum - amountToExplain) <= CENT_TOLERANCE) {
        hasMatchingCombination = true
        selected.forEach((isAdditional, costIndex) => {
          if (isAdditional) canBeAdditional[costIndex] = true
          else canBeIncluded[costIndex] = true
        })
      }
      return
    }

    if (sum > amountToExplain + CENT_TOLERANCE) return

    selected.push(false)
    search(index + 1, sum, selected)
    selected.pop()

    selected.push(true)
    search(index + 1, sum + costAmounts[index], selected)
    selected.pop()
  }

  search(0, 0, [])

  if (!hasMatchingCombination) return costs.map(() => null)

  return costs.map((_, index) => {
    if (canBeAdditional[index] && canBeIncluded[index]) return null
    return canBeAdditional[index]
  })
}
