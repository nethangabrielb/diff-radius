export interface Money {
  amountCents: number;
  currency: "USD" | "EUR";
}

export function formatCurrency(money: Money): string {
  const major = (money.amountCents / 100).toFixed(2);
  return `${money.currency} ${major}`;
}
