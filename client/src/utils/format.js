// Indian rupee amount with Indian digit grouping, e.g. ₹2,09,900. Rounds to whole rupees
// unless decimals are asked for.
export const formatRupees = (amount, decimals = 0) =>
  `₹${(Number(amount) || 0).toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
