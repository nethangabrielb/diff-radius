import { formatCurrency, type Money } from "@/barrel";

export function renderPriceLabel(money: Money): string {
  return `Total: ${formatCurrency(money)}`;
}
